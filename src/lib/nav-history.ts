/**
 * Recorrido del usuario dentro de la app, para que "Volver" lleve a la
 * pantalla de la que vino y no a un destino fijo.
 *
 * Es una pila de pantallas: si se vuelve a una que ya está, se corta ahí
 * (dashboard → colaboración → chat → colaboración deja dashboard →
 * colaboración), así "Volver" nunca entra en un ida y vuelta infinito.
 */
export interface NavEntry {
  path: string;
  href: string;
}

const MAX_ENTRIES = 20;
/** Parámetros de un solo uso: no tiene sentido volver a una URL con ellos. */
const ONE_OFF_PARAMS = ["session_id", "canceled", "created", "ok", "error"];

/** Formularios: no se vuelve a ellos después de enviarlos. */
function isSkipped(path: string): boolean {
  return path === "/campaigns/new" || /^\/campaigns\/[^/]+\/edit$/.test(path);
}

/** Pantallas principales: al llegar a una arranca un recorrido nuevo. */
const ROOTS = new Set([
  "/",
  "/dashboard",
  "/profile",
  "/profile/settings",
  "/campaigns",
  "/collaborations",
  "/messages",
  "/notifications",
  "/creators",
  "/premium",
  "/admin",
]);

/** Al ingresar se olvida el recorrido (puede ser de otra cuenta). */
function isAuth(path: string): boolean {
  return path === "/login" || path === "/register";
}

export function pushEntry(stack: NavEntry[], path: string, search: string): NavEntry[] {
  if (isSkipped(path)) return stack;

  const params = new URLSearchParams(search);
  ONE_OFF_PARAMS.forEach((name) => params.delete(name));
  const query = params.toString();
  const entry = { path, href: query ? `${path}?${query}` : path };

  if (isAuth(path)) return [];
  if (ROOTS.has(path)) return [entry];

  const index = stack.findIndex((item) => item.path === path);
  const previous = index >= 0 ? stack.slice(0, index) : stack;
  return [...previous, entry].slice(-MAX_ENTRIES);
}

/** Pantalla anterior a `path`, o null si se entró directo. */
export function previousEntry(stack: NavEntry[], path: string): NavEntry | null {
  const index = stack.findIndex((item) => item.path === path);
  return (index >= 0 ? stack[index - 1] : stack[stack.length - 1]) ?? null;
}

const labels: [RegExp, string | { brand: string; other: string }][] = [
  [/^\/$/, "Volver al inicio"],
  [/^\/dashboard$/, "Volver al dashboard"],
  [/^\/profile$/, { brand: "Volver al panel", other: "Volver a mi perfil" }],
  [/^\/profile\/settings$/, "Volver a mi perfil"],
  [/^\/profile\/portfolio\//, "Volver al portfolio"],
  [/^\/campaigns$/, { brand: "Volver a mis campañas", other: "Volver a campañas" }],
  [/^\/campaigns\/[^/]+\/account$/, "Volver al presupuesto"],
  [/^\/campaigns\//, "Volver al brief"],
  [/^\/collaborations$/, "Volver a colaboraciones"],
  [/^\/collaborations\//, "Volver a la colaboración"],
  [/^\/messages$/, "Volver a mensajes"],
  [/^\/messages\//, "Volver a la conversación"],
  [/^\/notifications$/, "Volver a notificaciones"],
  [/^\/creators$/, "Volver a creadores"],
  [/^\/wallet$/, { brand: "Volver a presupuestos", other: "Volver a mi wallet" }],
  [/^\/support$/, "Volver a soporte"],
  [/^\/support\//, "Volver al pedido de soporte"],
  [/^\/premium$/, "Volver a Premium"],
  [/^\/admin/, "Volver al panel admin"],
];

export function backLabel(path: string, isBrand: boolean): string {
  const label = labels.find(([pattern]) => pattern.test(path))?.[1] ?? "Volver";
  return typeof label === "string" ? label : isBrand ? label.brand : label.other;
}
