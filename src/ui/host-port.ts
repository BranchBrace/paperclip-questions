import { createHostPort } from "../host-port.js";

/** Appels à l'API de l'hôte en même origine, avec la session du navigateur (cookies + JSON). */
export const hostPort = createHostPort((path, init) => fetch(path, init));
