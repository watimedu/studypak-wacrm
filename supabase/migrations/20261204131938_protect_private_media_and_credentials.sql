-- Storage objects retain their existing paths. The app signs authorized
-- reads on demand and signs send-time links for the Meta API.
UPDATE storage.buckets SET public = false WHERE id IN ('chat-media', 'flow-media', 'avatars');

CREATE FUNCTION public.can_access_crm_media(bucket TEXT, object_path TEXT, write_access BOOLEAN)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.user_id = auth.uid()
      AND public.is_account_member(p.account_id, CASE WHEN write_access AND bucket <> 'avatars'
        THEN 'agent'::public.account_role_enum ELSE 'viewer'::public.account_role_enum END)
      AND CASE bucket
        WHEN 'avatars' THEN CASE WHEN write_access THEN split_part(object_path, '/', 1) = p.user_id::text
          ELSE EXISTS (SELECT 1 FROM public.profiles teammate WHERE teammate.account_id = p.account_id
            AND teammate.user_id::text = split_part(object_path, '/', 1)) END
        WHEN 'flow-media' THEN split_part(object_path, '/', 1) IN ('account-' || p.account_id::text, p.user_id::text)
        WHEN 'chat-media' THEN split_part(object_path, '/', 1) = 'account-' || p.account_id::text
        ELSE false
      END
  );
$$;
REVOKE ALL ON FUNCTION public.can_access_crm_media(TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_access_crm_media(TEXT, TEXT, BOOLEAN) TO authenticated;

DROP POLICY IF EXISTS "Avatars are publicly readable" ON storage.objects;
DROP POLICY IF EXISTS "Flow media is publicly readable" ON storage.objects;
DROP POLICY IF EXISTS "Chat media is publicly readable" ON storage.objects;
CREATE POLICY crm_teammates_read_avatars ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'avatars' AND public.can_access_crm_media(bucket_id, name, false));
CREATE POLICY crm_active_storage_read ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated
  USING (bucket_id NOT IN ('chat-media', 'flow-media', 'avatars') OR public.can_access_crm_media(bucket_id, name, false));
CREATE POLICY crm_active_storage_insert ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (bucket_id NOT IN ('chat-media', 'flow-media', 'avatars') OR public.can_access_crm_media(bucket_id, name, true));
CREATE POLICY crm_active_storage_update ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (bucket_id NOT IN ('chat-media', 'flow-media', 'avatars') OR public.can_access_crm_media(bucket_id, name, true))
  WITH CHECK (bucket_id NOT IN ('chat-media', 'flow-media', 'avatars') OR public.can_access_crm_media(bucket_id, name, true));
CREATE POLICY crm_active_storage_delete ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated
  USING (bucket_id NOT IN ('chat-media', 'flow-media', 'avatars') OR public.can_access_crm_media(bucket_id, name, true));

-- User-facing configuration reads can only fetch non-secret metadata.
REVOKE ALL ON public.whatsapp_config, public.ai_configs, public.webhook_endpoints FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, account_id, user_id, phone_number_id, waba_id, status, registered_at,
  connected_at, subscribed_apps_at, last_registration_error, mirror_inbound_media, created_at, updated_at)
  ON public.whatsapp_config TO authenticated;
GRANT UPDATE (mirror_inbound_media) ON public.whatsapp_config TO authenticated;
