-- Sample data for Database nodes. Runs once, when the database volume is new.
CREATE TABLE customers (
  id serial PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL UNIQUE,
  plan text NOT NULL,
  signed_up date NOT NULL
);

CREATE TABLE orders (
  id serial PRIMARY KEY,
  customer_id integer NOT NULL REFERENCES customers (id),
  total numeric(10, 2) NOT NULL,
  status text NOT NULL,
  placed_at timestamptz NOT NULL
);

INSERT INTO customers (name, email, plan, signed_up) VALUES
  ('Ada Byron', 'ada@example.com', 'pro', '2026-01-14'),
  ('Grace Hopper', 'grace@example.com', 'team', '2026-03-02'),
  ('Alan Turing', 'alan@example.com', 'free', '2026-05-21'),
  ('Katherine Johnson', 'katherine@example.com', 'pro', '2026-08-09');

INSERT INTO orders (customer_id, total, status, placed_at) VALUES
  (1, 49.00, 'paid', '2026-02-01 09:30+00'),
  (1, 49.00, 'paid', '2026-03-01 09:30+00'),
  (2, 199.00, 'paid', '2026-03-05 14:12+00'),
  (3, 0.00, 'refunded', '2026-06-01 11:00+00'),
  (4, 49.00, 'pending', '2026-12-20 16:45+00');

-- The app's queries are read-only, so the role it connects with only needs to read.
CREATE ROLE tributary_reader LOGIN PASSWORD 'reader';
GRANT SELECT ON ALL TABLES IN SCHEMA public TO tributary_reader;
