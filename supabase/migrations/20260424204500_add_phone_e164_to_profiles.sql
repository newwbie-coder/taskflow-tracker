ALTER TABLE public.profiles
ADD COLUMN IF NOT EXISTS phone_e164 TEXT;

ALTER TABLE public.profiles
DROP CONSTRAINT IF EXISTS profiles_phone_e164_digits_chk;

ALTER TABLE public.profiles
ADD CONSTRAINT profiles_phone_e164_digits_chk
CHECK (phone_e164 IS NULL OR phone_e164 ~ '^[0-9]{8,15}$');

CREATE UNIQUE INDEX IF NOT EXISTS profiles_phone_e164_unique_idx
ON public.profiles (phone_e164)
WHERE phone_e164 IS NOT NULL;
