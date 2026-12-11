export const SCHEMA = `
-- Aynı anda açılan sunucu kopyaları şemayı sırayla uygular.
SELECT pg_advisory_xact_lock(7270001);
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE IF NOT EXISTS companies (
  id         serial PRIMARY KEY,
  name       text NOT NULL,
  slug       text NOT NULL UNIQUE,
  timezone   text NOT NULL DEFAULT 'Europe/Istanbul',
  active     boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- auto: sistem boş olan kişiye dağıtır · choose: ziyaretçi kişiyi seçer
ALTER TABLE companies ADD COLUMN IF NOT EXISTS assignment text NOT NULL DEFAULT 'auto'
  CHECK (assignment IN ('auto','choose'));

CREATE TABLE IF NOT EXISTS users (
  id         serial PRIMARY KEY,
  email      text NOT NULL UNIQUE,
  name       text NOT NULL,
  slug       text NOT NULL UNIQUE,
  timezone   text NOT NULL DEFAULT 'Europe/Istanbul',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS memberships (
  company_id int NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  user_id    int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role       text NOT NULL CHECK (role IN ('admin','member')),
  PRIMARY KEY (company_id, user_id)
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  user_id    int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS calendar_connections (
  user_id        int PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  google_email   text NOT NULL,
  refresh_token  text NOT NULL,
  broken         boolean NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS availability_rules (
  id        serial PRIMARY KEY,
  user_id   int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  weekday   int NOT NULL CHECK (weekday BETWEEN 1 AND 7),
  start_min int NOT NULL CHECK (start_min >= 0),
  end_min   int NOT NULL CHECK (end_min <= 1440 AND end_min > start_min)
);

CREATE TABLE IF NOT EXISTS days_off (
  user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day     text NOT NULL,
  PRIMARY KEY (user_id, day)
);

CREATE TABLE IF NOT EXISTS event_types (
  id               serial PRIMARY KEY,
  company_id       int NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name             text NOT NULL,
  slug             text NOT NULL,
  description      text NOT NULL DEFAULT '',
  duration_min     int NOT NULL CHECK (duration_min BETWEEN 5 AND 480),
  buffer_min       int NOT NULL DEFAULT 0 CHECK (buffer_min BETWEEN 0 AND 240),
  min_notice_min   int NOT NULL DEFAULT 240 CHECK (min_notice_min >= 0),
  max_days         int NOT NULL DEFAULT 30 CHECK (max_days BETWEEN 1 AND 60),
  mode             text NOT NULL DEFAULT 'single' CHECK (mode IN ('single','round_robin','collective')),
  location_kind    text NOT NULL DEFAULT 'meet' CHECK (location_kind IN ('meet','phone','address')),
  location_detail  text NOT NULL DEFAULT '',
  active           boolean NOT NULL DEFAULT true,
  UNIQUE (company_id, slug)
);

CREATE TABLE IF NOT EXISTS event_type_hosts (
  event_type_id int NOT NULL REFERENCES event_types(id) ON DELETE CASCADE,
  user_id       int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (event_type_id, user_id)
);

CREATE TABLE IF NOT EXISTS bookings (
  id            serial PRIMARY KEY,
  company_id    int NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  event_type_id int NOT NULL REFERENCES event_types(id) ON DELETE CASCADE,
  token         text NOT NULL UNIQUE,
  starts_at     timestamptz NOT NULL,
  ends_at       timestamptz NOT NULL,
  guest_name    text NOT NULL,
  guest_email   text NOT NULL,
  guest_note    text NOT NULL DEFAULT '',
  status        text NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed','cancelled')),
  google_event_id text,
  google_owner_id int REFERENCES users(id) ON DELETE SET NULL,
  meet_url      text,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- Aynı kişiye, hangi şirketten olursa olsun, çakışan iki aktif randevu yazılamaz.
CREATE TABLE IF NOT EXISTS booking_hosts (
  booking_id int NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  user_id    int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  during     tstzrange NOT NULL,
  active     boolean NOT NULL DEFAULT true,
  PRIMARY KEY (booking_id, user_id),
  EXCLUDE USING gist (user_id WITH =, during WITH &&) WHERE (active)
);

-- Küçük CRM: her şirketin kendi kontak listesi.
ALTER TABLE companies ADD COLUMN IF NOT EXISTS questions jsonb NOT NULL DEFAULT '[]';

CREATE TABLE IF NOT EXISTS contacts (
  id           serial PRIMARY KEY,
  company_id   int NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  email        text NOT NULL,
  first_name   text NOT NULL,
  last_name    text NOT NULL DEFAULT '',
  phone        text NOT NULL DEFAULT '',
  organization text NOT NULL DEFAULT '',
  status       text NOT NULL DEFAULT 'yeni' CHECK (status IN ('yeni','gorusuldu','takipte','musteri','olumsuz')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, email)
);

CREATE TABLE IF NOT EXISTS contact_notes (
  id         serial PRIMARY KEY,
  contact_id int NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  user_id    int REFERENCES users(id) ON DELETE SET NULL,
  body       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE bookings ADD COLUMN IF NOT EXISTS contact_id int REFERENCES contacts(id) ON DELETE SET NULL;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS answers jsonb NOT NULL DEFAULT '[]';

-- KVKK: şirkete özel aydınlatma metni (boşsa varsayılan taslak) ve ziyaretçinin okuma onayı.
ALTER TABLE companies ADD COLUMN IF NOT EXISTS privacy_text text NOT NULL DEFAULT '';
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS privacy_ack_at timestamptz;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS consent_text text NOT NULL DEFAULT '';
ALTER TABLE companies ADD COLUMN IF NOT EXISTS legal jsonb NOT NULL DEFAULT '{}';
-- Açık rıza kanıtı: ne zaman verildi ve o an gösterilen metin.
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS consent_at timestamptz;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS consent_text text NOT NULL DEFAULT '';
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS consent_withdrawn_at timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash text NOT NULL DEFAULT '';

-- Google: verilen izinler, etkinliğin yazıldığı hesap, hatırlatmalar ve erteleme zamanı.
ALTER TABLE calendar_connections ADD COLUMN IF NOT EXISTS scopes text NOT NULL DEFAULT '';
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS google_account text;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS reminded_day_at timestamptz;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS reminded_hour_at timestamptz;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS moved_at timestamptz;
-- WhatsApp yalnızca formda izin verene, formda yazdığı numaraya gider.
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS guest_phone text NOT NULL DEFAULT '';
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS whatsapp_ok_at timestamptz;
-- Rıza anında gösterilen metin (ispat için).
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS whatsapp_consent_text text NOT NULL DEFAULT '';
-- CRM: görüşmeye gelindi mi, görüşme notu.
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS attendance text CHECK (attendance IN ('geldi','gelmedi'));
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS outcome_note text NOT NULL DEFAULT '';

-- CRM'den önce alınmış randevuları kontaklara bağlar.
INSERT INTO contacts (company_id, email, first_name)
  SELECT DISTINCT ON (company_id, guest_email) company_id, guest_email, guest_name FROM bookings
   WHERE contact_id IS NULL AND guest_email <> ''
   ORDER BY company_id, guest_email, created_at
  ON CONFLICT (company_id, email) DO NOTHING;
UPDATE bookings b SET contact_id = k.id FROM contacts k
 WHERE b.contact_id IS NULL AND k.company_id = b.company_id AND k.email = b.guest_email;

CREATE TABLE IF NOT EXISTS todos (
  id serial PRIMARY KEY,
  user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title text NOT NULL,
  day date NOT NULL,
  done_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Onay bekleyen hesap istekleri; onaylanana kadar kullanıcı değildir.
CREATE TABLE IF NOT EXISTS signup_requests (
  id            serial PRIMARY KEY,
  email         text NOT NULL UNIQUE,
  name          text NOT NULL,
  password_hash text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- Google'dan gelen isteklerde e-posta doğrulanmıştır ve şifre yoktur.
ALTER TABLE signup_requests ADD COLUMN IF NOT EXISTS verified boolean NOT NULL DEFAULT false;

-- Şirketin kendi sistemine giden bildirimler (tek yönlü). Anahtar şifreli saklanır.
ALTER TABLE companies ADD COLUMN IF NOT EXISTS webhook_url text NOT NULL DEFAULT '';
ALTER TABLE companies ADD COLUMN IF NOT EXISTS webhook_secret text NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS webhook_events (
  id           serial PRIMARY KEY,
  company_id   int NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  booking_id   int NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  kind         text NOT NULL,
  attempts     int NOT NULL DEFAULT 0,
  next_at      timestamptz NOT NULL DEFAULT now(),
  delivered_at timestamptz,
  failed_at    timestamptz,
  last_error   text,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS webhook_events_due ON webhook_events (next_at) WHERE delivered_at IS NULL AND failed_at IS NULL;

-- Veritabanı zamanlayıcısının /api/cron için kullandığı anahtar (docs/zamanlayici.sql üretir).
CREATE TABLE IF NOT EXISTS cron_keys (key text PRIMARY KEY);

-- Supabase tabloları genel anahtarla dışarı açabilir. RLS açık ve kural yok: yalnızca uygulamanın
-- kendi bağlantısı (tablo sahibi) okuyup yazar. Yeni tablo eklenirse buraya da yazılmalı.
ALTER TABLE companies ENABLE ROW LEVEL SECURITY;
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE calendar_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE availability_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE days_off ENABLE ROW LEVEL SECURITY;
ALTER TABLE event_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE event_type_hosts ENABLE ROW LEVEL SECURITY;
ALTER TABLE bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE booking_hosts ENABLE ROW LEVEL SECURITY;
ALTER TABLE contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE contact_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE todos ENABLE ROW LEVEL SECURITY;
ALTER TABLE signup_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE cron_keys ENABLE ROW LEVEL SECURITY;
`;
