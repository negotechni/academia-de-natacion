-- Migration 0018: Allow 'payment' (and preserve 'security') as target_type in platform_audit_logs
ALTER TABLE public.platform_audit_logs
  DROP CONSTRAINT IF EXISTS platform_audit_logs_target_type_check;

ALTER TABLE public.platform_audit_logs
  ADD CONSTRAINT platform_audit_logs_target_type_check
  CHECK (target_type IN ('academy', 'user', 'membership', 'invitation', 'session', 'security', 'system', 'client_link', 'client_request', 'payment'));
