CREATE TABLE IF NOT EXISTS povprasevanja (
  id TEXT PRIMARY KEY,
  ime TEXT NOT NULL,
  priimek TEXT NOT NULL,
  ustvarjeno TEXT NOT NULL,
  preklicano INTEGER NOT NULL DEFAULT 0,
  mail_poslan INTEGER NOT NULL DEFAULT 0
);
-- na_zalogi = 0 krši CHECK in razveljavi celotno povpraševanje, zato zaloge ni mogoče preseči.
CREATE TABLE IF NOT EXISTS postavke (
  povprasevanje_id TEXT NOT NULL REFERENCES povprasevanja(id),
  izdelek_id TEXT NOT NULL,
  ime TEXT NOT NULL,
  kolicina INTEGER NOT NULL CHECK (kolicina > 0),
  na_zalogi INTEGER NOT NULL CHECK (na_zalogi = 1),
  PRIMARY KEY (povprasevanje_id, izdelek_id)
);
CREATE INDEX IF NOT EXISTS postavke_izdelek ON postavke(izdelek_id);
