-- ==============================================================================
-- 2026-12-16: monthly share interest, December 15 dividends, safer first sign-in
-- ==============================================================================
-- 1. Share interest and settlements are tagged (category + shares_count) and a note is
--    added after the standard wording instead of replacing it.
-- 2. "10 shares" is no longer shortened to "1 shares" in the ledger description.
-- 3. An enrolled profile can only be claimed with the password the treasurer gave out.
-- 4. Share payments can carry the day the member really paid (p_date). It is optional, so
--    the app version already in use keeps working.
-- Safe to run more than once. No amounts are changed.

begin;

-- A new optional argument makes a new function, so the old ones must go first or calls
-- without p_date would match both. Permissions are restored at the end of this section.
drop function if exists public.treasurer_review_share_request(uuid, text, text);
drop function if exists public.treasurer_create_committed_share_request(uuid, numeric, boolean, text, text);
drop function if exists public.treasurer_settle_committed_shares(uuid, numeric, text, text);

-- Payment day for an entry: today in Manila unless a past day is given.
create or replace function public.share_payment_date(p_date date)
returns date
language plpgsql
stable
set search_path to 'public'
as $function$
declare
  v_today date := (now() at time zone 'Asia/Manila')::date;
begin
  if p_date is null then
    return v_today;
  end if;
  if p_date > v_today then
    raise exception 'The date cannot be in the future.';
  end if;
  if p_date < date '2000-01-01' then
    raise exception 'Choose a valid date.';
  end if;
  return p_date;
end;
$function$;

CREATE OR REPLACE FUNCTION public.treasurer_review_share_request(p_request_id uuid, p_action text, p_review_notes text DEFAULT NULL::text, p_date date DEFAULT NULL::date)
 RETURNS share_requests
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_req public.share_requests;
  v_pay_date date := public.share_payment_date(p_date);
  v_entry_id uuid;
  v_desc text;
  v_committed_cap numeric;
  v_shares_label text;
BEGIN
  IF v_uid IS NULL OR NOT public.is_treasurer() THEN
    RAISE EXCEPTION 'Treasurer privileges required to review share requests.';
  END IF;

  IF p_action NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Invalid review action. Expected approved or rejected.';
  END IF;

  SELECT * INTO v_req
  FROM public.share_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Share request not found.';
  END IF;

  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'This share request has already been processed (status: %).', v_req.status;
  END IF;

  IF p_action = 'approved' THEN
    v_shares_label := format(
      '%s %s',
      trim_scale(v_req.shares_count)::text,
      CASE WHEN v_req.shares_count = 1 THEN 'share' ELSE 'shares' END
    );

    IF v_req.request_type = 'committed' THEN
      v_committed_cap := ROUND((v_req.shares_count * v_req.per_share_value)::numeric, 2);

      UPDATE public.profiles
      SET committed_shares = COALESCE(committed_shares, 0) + v_req.shares_count,
          committed_capital = COALESCE(committed_capital, 0) + v_committed_cap
      WHERE id = v_req.member_id;

      v_desc := format(
        'Advance interest for committed shares (%s @ %s%%)',
        v_shares_label,
        trim_scale(v_req.advance_interest_rate)::text
      ) || COALESCE(
        ' - ' || NULLIF(
          NULLIF(TRIM(v_req.notes), ''),
          'Pending advance interest payment (to be paid later)'
        ),
        ''
      );

      INSERT INTO public.fund_entries (
        type,
        category,
        amount,
        shares_count,
        direction,
        member_id,
        member_name,
        recorded_by,
        description,
        date,
        reference_no
      )
      VALUES (
        'deposit',
        'share_interest_advance',
        COALESCE(NULLIF(v_req.advance_interest_amount, 0), v_req.amount),
        v_req.shares_count,
        'inflow',
        v_req.member_id,
        v_req.member_name,
        v_uid,
        v_desc,
        v_pay_date,
        v_req.reference_no
      )
      RETURNING id INTO v_entry_id;
    ELSE
      v_desc := COALESCE(
        NULLIF(TRIM(v_req.notes), ''),
        format(
          'Verified share contribution (%s @ %s/share)',
          v_shares_label,
          v_req.per_share_value
        )
      );

      INSERT INTO public.fund_entries (
        type,
        amount,
        shares_count,
        direction,
        member_id,
        member_name,
        recorded_by,
        description,
        date,
        reference_no
      )
      VALUES (
        'contribution',
        v_req.amount,
        v_req.shares_count,
        'inflow',
        v_req.member_id,
        v_req.member_name,
        v_uid,
        v_desc,
        v_pay_date,
        v_req.reference_no
      )
      RETURNING id INTO v_entry_id;
    END IF;

    UPDATE public.share_requests
    SET status = 'approved',
        reviewed_by = v_uid,
        reviewed_at = now(),
        review_notes = NULLIF(TRIM(p_review_notes), ''),
        fund_entry_id = v_entry_id
    WHERE id = p_request_id
    RETURNING * INTO v_req;
  ELSE
    UPDATE public.share_requests
    SET status = 'rejected',
        reviewed_by = v_uid,
        reviewed_at = now(),
        review_notes = NULLIF(TRIM(p_review_notes), '')
    WHERE id = p_request_id
    RETURNING * INTO v_req;
  END IF;

  RETURN v_req;
END;
$function$;

CREATE OR REPLACE FUNCTION public.treasurer_create_committed_share_request(p_member_id uuid, p_shares numeric, p_paid_now boolean DEFAULT false, p_reference_no text DEFAULT NULL::text, p_notes text DEFAULT NULL::text, p_date date DEFAULT NULL::date)
 RETURNS share_requests
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_profile public.profiles;
  v_pay_date date := public.share_payment_date(p_date);
  v_share_value numeric;
  v_interest_rate numeric;
  v_shares numeric;
  v_capital numeric;
  v_adv_interest numeric;
  v_shares_label text;
  v_entry_id uuid;
  v_req public.share_requests;
BEGIN
  IF v_uid IS NULL OR NOT public.is_treasurer() THEN
    RAISE EXCEPTION 'Treasurer privileges required to add committed shares for a member.';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = p_member_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Member profile not found.';
  END IF;

  v_shares := ROUND(COALESCE(p_shares, 0)::numeric, 2);
  IF v_shares <= 0 OR v_shares > 500 THEN
    RAISE EXCEPTION 'Shares count must be greater than 0 and at most 500.';
  END IF;

  SELECT
    COALESCE(share_value, 2000),
    COALESCE(default_monthly_interest_rate, 10.0)
  INTO v_share_value, v_interest_rate
  FROM public.app_settings
  ORDER BY id ASC
  LIMIT 1;

  IF v_share_value IS NULL OR v_share_value <= 0 THEN
    v_share_value := 2000;
  END IF;
  IF v_interest_rate IS NULL OR v_interest_rate <= 0 THEN
    v_interest_rate := 10.0;
  END IF;

  v_capital := ROUND((v_shares * v_share_value)::numeric, 2);
  v_adv_interest := ROUND((v_capital * (v_interest_rate / 100.0))::numeric, 2);
  v_shares_label := format(
    '%s %s',
    trim_scale(v_shares)::text,
    CASE WHEN v_shares = 1 THEN 'share' ELSE 'shares' END
  );

  IF COALESCE(p_paid_now, false) THEN
    UPDATE public.profiles
    SET committed_shares = COALESCE(committed_shares, 0) + v_shares,
        committed_capital = COALESCE(committed_capital, 0) + v_capital
    WHERE id = p_member_id;

    INSERT INTO public.fund_entries (
      type,
      category,
      amount,
      shares_count,
      direction,
      member_id,
      member_name,
      recorded_by,
      description,
      date,
      reference_no
    )
    VALUES (
      'deposit',
      'share_interest_advance',
      v_adv_interest,
      v_shares,
      'inflow',
      v_profile.id,
      v_profile.full_name,
      v_uid,
      format('Advance interest for committed shares (%s @ %s%%)', v_shares_label, trim_scale(v_interest_rate)::text)
        || COALESCE(' - ' || NULLIF(TRIM(p_notes), ''), ''),
      v_pay_date,
      NULLIF(TRIM(p_reference_no), '')
    )
    RETURNING id INTO v_entry_id;

    INSERT INTO public.share_requests (
      member_id,
      member_name,
      shares_count,
      per_share_value,
      amount,
      request_type,
      advance_interest_rate,
      advance_interest_amount,
      status,
      reference_no,
      notes,
      requested_date,
      reviewed_by,
      reviewed_at,
      review_notes,
      fund_entry_id
    )
    VALUES (
      v_profile.id,
      v_profile.full_name,
      v_shares,
      v_share_value,
      v_adv_interest,
      'committed',
      v_interest_rate,
      v_adv_interest,
      'approved',
      NULLIF(TRIM(p_reference_no), ''),
      NULLIF(TRIM(p_notes), ''),
      v_pay_date,
      v_uid,
      now(),
      'Advance interest paid upfront',
      v_entry_id
    )
    RETURNING * INTO v_req;
  ELSE
    INSERT INTO public.share_requests (
      member_id,
      member_name,
      shares_count,
      per_share_value,
      amount,
      request_type,
      advance_interest_rate,
      advance_interest_amount,
      status,
      reference_no,
      notes,
      requested_date
    )
    VALUES (
      v_profile.id,
      v_profile.full_name,
      v_shares,
      v_share_value,
      v_adv_interest,
      'committed',
      v_interest_rate,
      v_adv_interest,
      'pending',
      NULLIF(TRIM(p_reference_no), ''),
      COALESCE(NULLIF(TRIM(p_notes), ''), 'Pending advance interest payment (to be paid later)'),
      v_pay_date
    )
    RETURNING * INTO v_req;
  END IF;

  RETURN v_req;
END;
$function$;

CREATE OR REPLACE FUNCTION public.treasurer_settle_committed_shares(p_member_id uuid, p_shares_to_settle numeric DEFAULT NULL::numeric, p_reference_no text DEFAULT NULL::text, p_notes text DEFAULT NULL::text, p_date date DEFAULT NULL::date)
 RETURNS fund_entries
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_profile public.profiles;
  v_pay_date date := public.share_payment_date(p_date);
  v_first_commitment date;
  v_current_shares numeric;
  v_current_capital numeric;
  v_settle_shares numeric;
  v_settle_capital numeric;
  v_remaining_shares numeric;
  v_remaining_capital numeric;
  v_shares_label text;
  v_desc text;
  v_entry public.fund_entries;
BEGIN
  IF v_uid IS NULL OR NOT public.is_treasurer() THEN
    RAISE EXCEPTION 'Treasurer privileges required to settle committed shares.';
  END IF;

  SELECT * INTO v_profile
  FROM public.profiles
  WHERE id = p_member_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Member profile not found.';
  END IF;

  v_current_shares := ROUND(COALESCE(v_profile.committed_shares, 0)::numeric, 2);
  v_current_capital := ROUND(COALESCE(v_profile.committed_capital, 0)::numeric, 2);

  IF v_current_shares <= 0 OR v_current_capital <= 0 THEN
    RAISE EXCEPTION 'This member has no unpaid committed shares to settle.';
  END IF;

  v_settle_shares := ROUND(COALESCE(p_shares_to_settle, v_current_shares)::numeric, 2);
  IF v_settle_shares <= 0 OR v_settle_shares > v_current_shares THEN
    RAISE EXCEPTION 'Shares to settle must be greater than 0 and at most %.', v_current_shares;
  END IF;

  -- Capital cannot be paid before it was committed: monthly interest would ignore it.
  SELECT MIN(f.date) INTO v_first_commitment
  FROM public.fund_entries f
  WHERE f.member_id = p_member_id
    AND f.type = 'deposit'
    AND f.direction = 'inflow'
    AND NOT f.voided
    AND (
      f.category = 'share_interest_advance'
      OR (f.category IS NULL AND f.description ILIKE '%advance interest%')
    );
  IF v_pay_date < COALESCE(v_first_commitment, v_profile.joined_date) THEN
    RAISE EXCEPTION 'The payment cannot be earlier than the day the shares were committed.';
  END IF;

  IF v_settle_shares >= v_current_shares THEN
    v_settle_shares := v_current_shares;
    v_settle_capital := v_current_capital;
    v_remaining_shares := 0;
    v_remaining_capital := 0;
  ELSE
    v_settle_capital := ROUND((v_current_capital * (v_settle_shares / v_current_shares))::numeric, 2);
    v_remaining_shares := GREATEST(0, ROUND((v_current_shares - v_settle_shares)::numeric, 2));
    v_remaining_capital := GREATEST(0, ROUND((v_current_capital - v_settle_capital)::numeric, 2));
  END IF;

  UPDATE public.profiles
  SET committed_shares = v_remaining_shares,
      committed_capital = v_remaining_capital
  WHERE id = p_member_id;

  v_shares_label := format(
    '%s %s',
    trim_scale(v_settle_shares)::text,
    CASE WHEN v_settle_shares = 1 THEN 'share' ELSE 'shares' END
  );

  v_desc := format('Committed share capital settled (%s converted to paid-up capital)', v_shares_label)
    || COALESCE(' - ' || NULLIF(TRIM(p_notes), ''), '');

  INSERT INTO public.fund_entries (
    type,
    category,
    amount,
    shares_count,
    direction,
    member_id,
    member_name,
    recorded_by,
    description,
    date,
    reference_no
  )
  VALUES (
    'contribution',
    'share_settlement',
    v_settle_capital,
    v_settle_shares,
    'inflow',
    v_profile.id,
    v_profile.full_name,
    v_uid,
    v_desc,
    v_pay_date,
    NULLIF(TRIM(p_reference_no), '')
  )
  RETURNING * INTO v_entry;

  RETURN v_entry;
END;
$function$;

-- Only signed-in users may call these; each one also checks that the caller is the treasurer.
revoke all on function public.treasurer_review_share_request(uuid, text, text, date) from public, anon;
revoke all on function public.treasurer_create_committed_share_request(uuid, numeric, boolean, text, text, date) from public, anon;
revoke all on function public.treasurer_settle_committed_shares(uuid, numeric, text, text, date) from public, anon;
grant execute on function public.treasurer_review_share_request(uuid, text, text, date) to authenticated, service_role;
grant execute on function public.treasurer_create_committed_share_request(uuid, numeric, boolean, text, text, date) to authenticated, service_role;
grant execute on function public.treasurer_settle_committed_shares(uuid, numeric, text, text, date) to authenticated, service_role;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_username text;
  v_full_name text;
  v_role text;
  v_enrolled public.profiles;
begin
  v_username := coalesce(
    nullif(trim(new.raw_user_meta_data->>'username'), ''),
    nullif(split_part(new.email, '@', 1), ''),
    'user_' || substr(new.id::text, 1, 8)
  );

  -- A profile the treasurer enrolled that has no login yet.
  select p.* into v_enrolled
  from public.profiles p
  where lower(p.username) = lower(v_username)
    and not exists (select 1 from auth.users u where u.id = p.id)
  limit 1
  for update;

  if found then
    -- Only the person holding the password the treasurer gave out may take it over.
    if v_enrolled.generated_password is not null
      and coalesce(new.encrypted_password, '') <> ''
      and new.encrypted_password
        = extensions.crypt(v_enrolled.generated_password, new.encrypted_password)
    then
      update public.profiles
      set id = new.id,
          generated_password = null
      where id = v_enrolled.id;
      return new;
    end if;

    -- The registration form always sends a username: stop it, so a stranger can
    -- neither open the member's records nor block the member's own first sign-in.
    if coalesce(trim(new.raw_user_meta_data->>'username'), '') <> '' then
      raise exception 'This username is reserved for an enrolled member.';
    end if;
  end if;

  v_full_name := coalesce(
    nullif(trim(new.raw_user_meta_data->>'full_name'), ''),
    nullif(trim(new.raw_user_meta_data->>'name'), ''),
    v_username
  );

  if exists (select 1 from public.profiles where lower(username) = lower(v_username)) then
    v_username := v_username || '_' || substr(new.id::text, 1, 8);
  end if;

  v_role := case when exists (select 1 from public.profiles) then 'member' else 'treasurer' end;

  insert into public.profiles (
    id, username, full_name, role, avatar_url, phone_number, joined_date, status
  ) values (
    new.id,
    v_username,
    v_full_name,
    v_role,
    new.raw_user_meta_data->>'avatar_url',
    new.raw_user_meta_data->>'phone_number',
    (now() at time zone 'Asia/Manila')::date,
    'active'
  )
  on conflict (id) do nothing;

  return new;
end;
$function$;

-- Tag older rows so reports no longer depend on the wording.
update public.fund_entries
set category = case
      when type = 'contribution' then 'share_settlement'
      when description ilike '%advance interest%' then 'share_interest_advance'
      else 'share_interest_monthly'
    end
where category is null
  and direction = 'inflow'
  and (
    (type = 'deposit' and description ~* '(committed|share interest|advance interest)')
    or (type = 'contribution' and description ~* 'committed share.*settl')
  );

update public.fund_entries f
set shares_count = coalesce(
  (select r.shares_count from public.share_requests r where r.fund_entry_id = f.id limit 1),
  substring(f.description from '\(([0-9.]+) shares? @')::numeric
)
where f.category = 'share_interest_advance'
  and f.shares_count is null;

commit;

-- Make the API notice the new optional date right away.
notify pgrst, 'reload schema';
