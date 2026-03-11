
-- Enum for roles
CREATE TYPE public.app_role AS ENUM ('owner', 'manager', 'employee');

-- Profiles table
CREATE TABLE public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  full_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- User roles table
CREATE TABLE public.user_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role app_role NOT NULL,
  UNIQUE(user_id, role)
);
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

-- Manager-employee relationship
CREATE TABLE public.team_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  manager_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(manager_id, employee_id)
);
ALTER TABLE public.team_members ENABLE ROW LEVEL SECURITY;

-- Task categories
CREATE TABLE public.categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;

-- Task templates
CREATE TABLE public.task_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  category_id UUID NOT NULL REFERENCES public.categories(id) ON DELETE CASCADE,
  expected_duration_minutes INT,
  created_by UUID NOT NULL REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.task_templates ENABLE ROW LEVEL SECURITY;

-- Tasks (assignments)
CREATE TABLE public.tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id UUID NOT NULL REFERENCES public.task_templates(id),
  assigned_to UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  assigned_by UUID NOT NULL REFERENCES auth.users(id),
  priority INT NOT NULL DEFAULT 3,
  queue_order INT NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'completed', 'paused')),
  start_time TIMESTAMPTZ,
  end_time TIMESTAMPTZ,
  duration_seconds INT,
  expected_completion_minutes INT,
  auto_pause_limit_minutes INT DEFAULT 180,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;

-- Idle logs
CREATE TABLE public.idle_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  idle_start_time TIMESTAMPTZ NOT NULL DEFAULT now(),
  idle_end_time TIMESTAMPTZ,
  idle_duration_seconds INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.idle_logs ENABLE ROW LEVEL SECURITY;

-- Security definer function for role checking
CREATE OR REPLACE FUNCTION public.has_role(_user_id UUID, _role app_role)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id AND role = _role
  )
$$;

-- Function to check if user is manager of employee
CREATE OR REPLACE FUNCTION public.is_manager_of(_manager_id UUID, _employee_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.team_members
    WHERE manager_id = _manager_id AND employee_id = _employee_id
  )
$$;

-- Updated_at trigger function
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

-- Triggers
CREATE TRIGGER update_profiles_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER update_task_templates_updated_at BEFORE UPDATE ON public.task_templates FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER update_tasks_updated_at BEFORE UPDATE ON public.tasks FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Auto-create profile on signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name)
  VALUES (NEW.id, NEW.email, COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.email));
  -- Default role: employee
  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, 'employee');
  RETURN NEW;
END;
$$;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- RLS Policies

-- Profiles: everyone authenticated can read, users update own
CREATE POLICY "Authenticated users can view profiles" ON public.profiles FOR SELECT TO authenticated USING (true);
CREATE POLICY "Users can update own profile" ON public.profiles FOR UPDATE TO authenticated USING (auth.uid() = id);

-- User roles: owners can manage, managers can view team, users see own
CREATE POLICY "Users can view own roles" ON public.user_roles FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Owners can view all roles" ON public.user_roles FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'owner'));
CREATE POLICY "Owners can manage roles" ON public.user_roles FOR INSERT TO authenticated WITH CHECK (public.has_role(auth.uid(), 'owner'));
CREATE POLICY "Owners can update roles" ON public.user_roles FOR UPDATE TO authenticated USING (public.has_role(auth.uid(), 'owner'));
CREATE POLICY "Owners can delete roles" ON public.user_roles FOR DELETE TO authenticated USING (public.has_role(auth.uid(), 'owner'));

-- Team members
CREATE POLICY "Owners can view all teams" ON public.team_members FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'owner'));
CREATE POLICY "Managers can view own team" ON public.team_members FOR SELECT TO authenticated USING (auth.uid() = manager_id);
CREATE POLICY "Employees can see their manager" ON public.team_members FOR SELECT TO authenticated USING (auth.uid() = employee_id);
CREATE POLICY "Owners can manage teams" ON public.team_members FOR ALL TO authenticated USING (public.has_role(auth.uid(), 'owner'));
CREATE POLICY "Managers can manage own team" ON public.team_members FOR INSERT TO authenticated WITH CHECK (public.has_role(auth.uid(), 'manager') AND auth.uid() = manager_id);

-- Categories: authenticated can read, owners/managers can manage
CREATE POLICY "Authenticated users can view categories" ON public.categories FOR SELECT TO authenticated USING (true);
CREATE POLICY "Owners can manage categories" ON public.categories FOR ALL TO authenticated USING (public.has_role(auth.uid(), 'owner'));
CREATE POLICY "Managers can manage categories" ON public.categories FOR INSERT TO authenticated WITH CHECK (public.has_role(auth.uid(), 'manager'));
CREATE POLICY "Managers can update categories" ON public.categories FOR UPDATE TO authenticated USING (public.has_role(auth.uid(), 'manager'));

-- Task templates: authenticated read, owners/managers manage
CREATE POLICY "Authenticated users can view templates" ON public.task_templates FOR SELECT TO authenticated USING (true);
CREATE POLICY "Owners can manage templates" ON public.task_templates FOR ALL TO authenticated USING (public.has_role(auth.uid(), 'owner'));
CREATE POLICY "Managers can create templates" ON public.task_templates FOR INSERT TO authenticated WITH CHECK (public.has_role(auth.uid(), 'manager'));
CREATE POLICY "Managers can update own templates" ON public.task_templates FOR UPDATE TO authenticated USING (public.has_role(auth.uid(), 'manager'));
CREATE POLICY "Managers can delete own templates" ON public.task_templates FOR DELETE TO authenticated USING (public.has_role(auth.uid(), 'manager'));

-- Tasks: employees see own, managers see team, owners see all
CREATE POLICY "Employees can view own tasks" ON public.tasks FOR SELECT TO authenticated USING (auth.uid() = assigned_to);
CREATE POLICY "Managers can view team tasks" ON public.tasks FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'manager') AND public.is_manager_of(auth.uid(), assigned_to));
CREATE POLICY "Owners can view all tasks" ON public.tasks FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'owner'));
CREATE POLICY "Employees can update own tasks" ON public.tasks FOR UPDATE TO authenticated USING (auth.uid() = assigned_to);
CREATE POLICY "Managers can assign tasks" ON public.tasks FOR INSERT TO authenticated WITH CHECK (public.has_role(auth.uid(), 'manager') OR public.has_role(auth.uid(), 'owner'));
CREATE POLICY "Managers can update team tasks" ON public.tasks FOR UPDATE TO authenticated USING (public.has_role(auth.uid(), 'manager') AND public.is_manager_of(auth.uid(), assigned_to));
CREATE POLICY "Owners can manage all tasks" ON public.tasks FOR ALL TO authenticated USING (public.has_role(auth.uid(), 'owner'));

-- Idle logs
CREATE POLICY "Employees can view own idle logs" ON public.idle_logs FOR SELECT TO authenticated USING (auth.uid() = employee_id);
CREATE POLICY "Employees can manage own idle logs" ON public.idle_logs FOR INSERT TO authenticated WITH CHECK (auth.uid() = employee_id);
CREATE POLICY "Employees can update own idle logs" ON public.idle_logs FOR UPDATE TO authenticated USING (auth.uid() = employee_id);
CREATE POLICY "Managers can view team idle logs" ON public.idle_logs FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'manager') AND public.is_manager_of(auth.uid(), employee_id));
CREATE POLICY "Owners can view all idle logs" ON public.idle_logs FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'owner'));
