-- Create enum types
CREATE TYPE loan_status_enum AS ENUM ('pending', 'payment_requested', 'paid');
CREATE TYPE loan_type_enum AS ENUM ('member', 'external', 'institution');
CREATE TYPE payment_status_enum AS ENUM ('pending', 'confirmed');

-- Create loans table
CREATE TABLE loans (
  id uuid PRIMARY KEY,
  borrower_id uuid NOT NULL,
  lender_id uuid,
  lender_name text NOT NULL,
  amount numeric NOT NULL,
  interest_rate numeric,
  due_date date,
  reminder_date date,
  status loan_status_enum DEFAULT 'pending',
  type loan_type_enum NOT NULL,
  created_by_id uuid NOT NULL,
  is_aggregated boolean DEFAULT false,
  created_at timestamp with time zone DEFAULT now(),
  updated_at timestamp with time zone DEFAULT now()
);

-- Create loan_payments table
CREATE TABLE loan_payments (
  id uuid PRIMARY KEY,
  loan_id uuid NOT NULL REFERENCES loans(id) ON DELETE CASCADE,
  payer_id uuid NOT NULL,
  amount numeric NOT NULL,
  date date NOT NULL,
  attachment_id uuid,
  status payment_status_enum DEFAULT 'pending',
  created_at timestamp with time zone DEFAULT now(),
  updated_at timestamp with time zone DEFAULT now()
);

-- Create loan_edit_history table
CREATE TABLE loan_edit_history (
  id uuid PRIMARY KEY,
  loan_id uuid NOT NULL REFERENCES loans(id) ON DELETE CASCADE,
  edited_by_id uuid NOT NULL,
  field_changed text NOT NULL,
  old_value text,
  new_value text,
  reason text,
  acknowledged boolean DEFAULT false,
  created_at timestamp with time zone DEFAULT now()
);

-- Create indexes
CREATE INDEX idx_loans_borrower_id ON loans(borrower_id);
CREATE INDEX idx_loans_lender_id ON loans(lender_id);
CREATE INDEX idx_loans_created_by_id ON loans(created_by_id);
CREATE INDEX idx_loans_due_date ON loans(due_date);
CREATE INDEX idx_loans_reminder_date ON loans(reminder_date);
CREATE INDEX idx_loan_payments_loan_id ON loan_payments(loan_id);
CREATE INDEX idx_loan_payments_payer_id ON loan_payments(payer_id);
CREATE INDEX idx_loan_edit_history_loan_id ON loan_edit_history(loan_id);
