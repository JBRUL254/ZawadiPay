
-- =========================================
-- ZAWADIPAY PAYSTACK DEPOSIT MIGRATION
-- =========================================

-- 1. Create deposit records
CREATE TABLE IF NOT EXISTS public.paystack_deposits (
    reference TEXT PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    amount_kes NUMERIC(14,2) NOT NULL
        CHECK (amount_kes >= 50),
    phone TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'success', 'failed')),
    paystack_status TEXT DEFAULT 'pending',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    paid_at TIMESTAMPTZ
);

-- 2. Enable Row Level Security
ALTER TABLE public.paystack_deposits
ENABLE ROW LEVEL SECURITY;

-- Users can only read their own deposit records
CREATE POLICY "Users can view own deposits"
ON public.paystack_deposits
FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

-- No client-side insert or update policies.
-- Only trusted backend service-role access can modify deposits.

-- 3. Secure wallet credit function
CREATE OR REPLACE FUNCTION public.credit_paystack_deposit(
    p_reference TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    d public.paystack_deposits%ROWTYPE;
BEGIN
    SELECT *
    INTO d
    FROM public.paystack_deposits
    WHERE reference = p_reference
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Deposit reference not found';
    END IF;

    -- Prevent duplicate credits
    IF d.status = 'success' THEN
        RETURN;
    END IF;

    -- Credit the existing wallet ledger
    INSERT INTO public.wallet_ledger (
        user_id,
        entry_type,
        amount_kes,
        status,
        provider_reference,
        description
    )
    VALUES (
        d.user_id,
        'deposit',
        d.amount_kes,
        'posted',
        d.reference,
        'Paystack M-PESA deposit'
    );

    -- Mark deposit as successful
    UPDATE public.paystack_deposits
    SET
        status = 'success',
        paystack_status = 'success',
        paid_at = NOW()
    WHERE reference = p_reference;

END;
$$;

-- 4. Restrict execution to trusted backend
REVOKE ALL ON FUNCTION
public.credit_paystack_deposit(TEXT)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
public.credit_paystack_deposit(TEXT)
TO service_role;
