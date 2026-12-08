-- Block public Auth sign-ups. New users must be invited (invited_at set)
-- or already listed in public.invites. Hiding the login button is not enough
-- because the anon key can still call /auth/v1/signup.

CREATE OR REPLACE FUNCTION public.enforce_invite_only_signup()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.invited_at IS NOT NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.email IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.invites
    WHERE lower(email) = lower(NEW.email)
      AND status IN ('pending', 'accepted')
  ) THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Sign up is invite-only. Ask your manager to send an invite.';
END;
$$;

DROP TRIGGER IF EXISTS enforce_invite_only_signup ON auth.users;

CREATE TRIGGER enforce_invite_only_signup
  BEFORE INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_invite_only_signup();
