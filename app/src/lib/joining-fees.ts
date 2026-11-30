// Joining fees in minor units (cents). The database charges the same registration
// amount (on_profile_submitted); keep these in step with it.
export const REGISTRATION_MINOR = 60000; // KSh 600, once, every member
export const PASSBOOK_MINOR = 10000; // KSh 100, only if the member wants a Passbook
export const GROUP_BOOK_MINOR = 20000; // KSh 200, chamas only
export const MAINTENANCE_MINOR = 20000; // KSh 200 a month, every member (staff exempt)
