import { createAuthClient } from "better-auth/react";

// Same origin as the admin app, so no baseURL is needed.
export const authClient = createAuthClient();
