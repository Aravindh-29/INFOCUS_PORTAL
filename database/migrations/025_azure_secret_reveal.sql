CREATE TABLE azure_secret_reveal_attempts (
 session_hash text PRIMARY KEY REFERENCES sessions(token_hash) ON DELETE CASCADE,
 state_hash text NOT NULL UNIQUE, tenant_id uuid NOT NULL, client_id uuid NOT NULL,
 verifier text NOT NULL, nonce text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL
);

CREATE TABLE azure_secret_reveal_grants (
 session_hash text PRIMARY KEY REFERENCES sessions(token_hash) ON DELETE CASCADE,
 tenant_id uuid NOT NULL, client_id uuid NOT NULL, object_id uuid NOT NULL,
 proof_hash text NOT NULL, expires_at timestamptz NOT NULL
);
