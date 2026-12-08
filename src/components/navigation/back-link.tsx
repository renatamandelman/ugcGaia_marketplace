"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useSyncExternalStore } from "react";
import { ArrowLeftIcon } from "@/components/ui/icons";
import { backLabel, previousEntry, pushEntry, type NavEntry } from "@/lib/nav-history";

const STORAGE_KEY = "gaia:nav";
const CHANGE_EVENT = "gaia:nav-change";

function readRaw(): string {
  try {
    return sessionStorage.getItem(STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

function parse(raw: string): { stack: NavEntry[]; isBrand: boolean } {
  try {
    const value = JSON.parse(raw);
    if (Array.isArray(value?.stack)) return value;
  } catch {
    // Sin recorrido guardado: se usa el destino por defecto.
  }
  return { stack: [], isBrand: false };
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => window.removeEventListener(CHANGE_EVENT, onChange);
}

function Tracker({ isBrand }: { isBrand: boolean }) {
  const pathname = usePathname();
  const search = useSearchParams().toString();

  useEffect(() => {
    try {
      const stack = pushEntry(parse(readRaw()).stack, pathname, search);
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ stack, isBrand }));
      window.dispatchEvent(new Event(CHANGE_EVENT));
    } catch {
      // Navegador sin storage: "Volver" usa el destino por defecto.
    }
  }, [pathname, search, isBrand]);

  return null;
}

/** Registra cada pantalla visitada. Va una sola vez, en el layout. */
export function NavigationTracker({ isBrand }: { isBrand: boolean }) {
  return (
    <Suspense fallback={null}>
      <Tracker isBrand={isBrand} />
    </Suspense>
  );
}

/**
 * "Volver" a la pantalla de la que vino el usuario. Si entró directo (un
 * mail, un link compartido), usa el destino por defecto.
 */
export function BackLink({ href, label }: { href: string; label: string }) {
  const pathname = usePathname();
  const raw = useSyncExternalStore(subscribe, readRaw, () => "");
  const { stack, isBrand } = parse(raw);
  const previous = previousEntry(stack, pathname);

  return (
    <Link
      href={previous?.href ?? href}
      className="inline-flex items-center gap-2 text-sm font-medium text-brand transition-colors hover:text-brand-deep"
    >
      <ArrowLeftIcon width={16} height={16} />
      {previous ? backLabel(previous.path, isBrand) : label}
    </Link>
  );
}
