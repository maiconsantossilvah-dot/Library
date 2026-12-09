ALTER TABLE oauth_states ADD COLUMN return_url TEXT;
ALTER TABLE oauth_states ADD COLUMN completion_key TEXT;
ALTER TABLE oauth_states ADD COLUMN initiating_session_hash TEXT;
