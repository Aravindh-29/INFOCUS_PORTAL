#!/usr/bin/env bash
# Run from the portal installation directory as the application service user.
set +x
set -euo pipefail

if [[ ! -r .env.local || ! -r src/server/db.ts || ! -r src/server/password.ts ]]; then
  echo 'Run this from the portal directory with an account that can read .env.local.' >&2
  exit 1
fi

IFS= read -r -s -p 'New password for admin@infocus.local (12–200 characters): ' new_password </dev/tty
printf '\n' >/dev/tty
IFS= read -r -s -p 'Confirm new password: ' confirmation </dev/tty
printf '\n' >/dev/tty
if [[ "$new_password" != "$confirmation" ]]; then
  echo 'Passwords do not match. No changes made.' >&2
  exit 1
fi
unset confirmation

# The password is passed on a pipe, never in the Node command line or environment.
printf '%s' "$new_password" | node --env-file=.env.local --experimental-strip-types --input-type=module -e '
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {pool, transaction, audit} from "./src/server/db.ts";
import {hashPassword} from "./src/server/password.ts";
import {setupAdminEmail} from "./src/server/login-policy.ts";

try {
  const password = readFileSync(0, "utf8");
  if (password.length < 12 || password.length > 200) throw new Error("Use a password of 12–200 characters.");
  const hash = await hashPassword(password);
  await transaction(async db => {
    const account = await db.query(
      `SELECT e.id FROM employees e JOIN local_credentials c ON c.employee_id=e.id
       WHERE lower(e.email)=$1 AND c.login_email=$1 AND e.auth_source=$2
         AND e.employment_status=$3 AND $4=ANY(e.roles) FOR UPDATE OF e,c`,
      [setupAdminEmail, "local", "Active", "Admin"]
    );
    if (account.rowCount !== 1) throw new Error("Expected one active local setup Admin. No changes made.");
    const id = account.rows[0].id;
    await db.query("UPDATE local_credentials SET password_hash=$2, must_change_password=false WHERE employee_id=$1", [id, hash]);
    await db.query("DELETE FROM sessions WHERE employee_id=$1", [id]);
    const throttleKeys = [setupAdminEmail, "password-change:"+id, "azure-secret-reveal:"+id]
      .map(key => createHash("sha256").update(key).digest("hex"));
    await db.query("DELETE FROM login_attempts WHERE identifier=ANY($1::text[])", [throttleKeys]);
    await audit(db, null, "PasswordChanged", "employee", id, {method:"server-recovery", sessionsRevoked:true});
  });
  console.log("Local setup Admin password reset. Existing sessions for that account have been signed out.");
} catch (error) {
  console.error("Recovery failed:", error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
'
