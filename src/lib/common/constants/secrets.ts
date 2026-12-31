/** What a secret may be named: letters, digits and _, since it's read from SECRET_<name> in .env. */
export const SECRET_NAME = /^[A-Za-z0-9_]+$/;
