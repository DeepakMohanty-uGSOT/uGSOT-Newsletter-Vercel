// The password a new admin gets when whoever adds them doesn't set one.
//
// Stored as plain text on purpose: super admins need to read it to pass it on.
// It only ever works until the new admin's first sign-in, where they're forced
// to replace it (see mustChangePassword).
import { getSetting, saveSetting } from "./appSettings.js";

const SETTING_KEY = "default_admin_password";
const BUILT_IN_DEFAULT = "newuser@123";

export async function getDefaultPassword(): Promise<string> {
  return (await getSetting(SETTING_KEY))?.value ?? BUILT_IN_DEFAULT;
}

export async function setDefaultPassword(value: string, adminEmail: string | null): Promise<void> {
  await saveSetting(SETTING_KEY, value, adminEmail);
}
