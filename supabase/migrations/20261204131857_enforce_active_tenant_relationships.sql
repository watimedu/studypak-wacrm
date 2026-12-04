CREATE OR REPLACE FUNCTION public.is_account_member(
  target_account_id UUID, min_role public.account_role_enum DEFAULT 'viewer'
) RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p JOIN public.accounts a ON a.id = p.account_id
    WHERE p.user_id = auth.uid() AND a.id = target_account_id AND a.status = 'active'
      -- The enum is ordered owner, admin, agent, viewer.
      AND p.account_role <= min_role
  );
$$;

-- The caller may still read their own account's approval/suspension status.
ALTER POLICY accounts_select ON public.accounts USING (
  EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = auth.uid() AND p.account_id = accounts.id)
);

ALTER POLICY notifications_select ON public.notifications USING (
  auth.uid() = user_id AND public.is_account_member(account_id)
);
ALTER POLICY notifications_update ON public.notifications USING (
  auth.uid() = user_id AND public.is_account_member(account_id)
) WITH CHECK (auth.uid() = user_id AND public.is_account_member(account_id));

ALTER TABLE public.contacts ADD CONSTRAINT contacts_id_account_unique UNIQUE (id, account_id);
ALTER TABLE public.conversations
  DROP CONSTRAINT conversations_contact_id_fkey,
  ADD CONSTRAINT conversations_contact_id_fkey
    FOREIGN KEY (contact_id, account_id) REFERENCES public.contacts(id, account_id) ON DELETE CASCADE;

CREATE FUNCTION public.guard_conversation_assignee()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.assigned_agent_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.profiles p WHERE p.user_id = NEW.assigned_agent_id AND p.account_id = NEW.account_id
  ) THEN
    RAISE EXCEPTION 'Conversation assignee must belong to the account' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_conversation_assignee() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER guard_conversation_assignee BEFORE INSERT OR UPDATE OF assigned_agent_id, account_id
  ON public.conversations FOR EACH ROW EXECUTE FUNCTION public.guard_conversation_assignee();

ALTER POLICY contact_tags_modify ON public.contact_tags WITH CHECK (
  EXISTS (SELECT 1 FROM public.contacts c JOIN public.tags t ON t.account_id = c.account_id
    WHERE c.id = contact_tags.contact_id AND t.id = contact_tags.tag_id
      AND public.is_account_member(c.account_id, 'agent'))
);
ALTER POLICY contact_custom_values_modify ON public.contact_custom_values WITH CHECK (
  EXISTS (SELECT 1 FROM public.contacts c JOIN public.custom_fields f ON f.account_id = c.account_id
    WHERE c.id = contact_custom_values.contact_id AND f.id = contact_custom_values.custom_field_id
      AND public.is_account_member(c.account_id, 'agent'))
);

NOTIFY pgrst, 'reload schema';
