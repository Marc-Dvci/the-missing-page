-- The archive as rows: 42,749 decisions and what each reviewer found, or found missing, in the file.
-- Plain Postgres. It runs on YugabyteDB and on any Postgres 15 or later.

CREATE TABLE IF NOT EXISTS treatment (
  id     text PRIMARY KEY,
  name   text NOT NULL,
  parent text REFERENCES treatment (id)
);

CREATE TABLE IF NOT EXISTS decision (
  key       text PRIMARY KEY,
  reference text    NOT NULL,             -- the number the state publishes, "MN25-43459"
  year      integer NOT NULL,
  won       boolean NOT NULL,             -- the patient got the treatment
  treatment text    NOT NULL REFERENCES treatment (id),
  category  text    NOT NULL REFERENCES treatment (id),
  condition text    NOT NULL
);

CREATE TABLE IF NOT EXISTS finding (
  decision text    NOT NULL REFERENCES decision (key),
  place    integer NOT NULL,
  kind     text    NOT NULL,              -- one of the 24 kinds of evidence
  gap      text CHECK (gap IN ('undocumented', 'not_met', 'not_proven')),  -- null when the file showed it
  fix      text CHECK (fix IN ('document', 'step', 'none')),  -- what could have answered the reviewer, since 2021
  detail   text    NOT NULL,              -- what exactly was shown or missing
  quote    text    NOT NULL,              -- the reviewer's own words
  page     text,                          -- the page that would have answered the reviewer
  PRIMARY KEY (decision, place)
);

CREATE TABLE IF NOT EXISTS weight (
  feature    text    NOT NULL,            -- 'treatment evolocumab', 'shows lab' or 'word statin'
  kind       text    NOT NULL,            -- the kind of evidence it makes likelier to be missing, or less likely
  hundredths integer NOT NULL,
  PRIMARY KEY (feature, kind)
);

CREATE INDEX IF NOT EXISTS decision_treatment ON decision (treatment);
CREATE INDEX IF NOT EXISTS finding_gap ON finding (gap, kind);
