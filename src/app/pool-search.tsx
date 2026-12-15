"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { parsePoolInput } from "@/report/pool-input";
import { Arrow } from "./controls";

export function PoolSearch({ autoFocus = false }: { autoFocus?: boolean }) {
  const router = useRouter();
  const id = useId();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <form className="search" noValidate onSubmit={event => {
      event.preventDefault();
      const parsed = parsePoolInput(value);
      if ("error" in parsed) return setError(parsed.error);
      setError(null);
      setValue("");
      router.push(`/pool/${parsed.address}`);
    }}>
      <label htmlFor={id}>Solana pool address, token address or link</label>
      <div>
        <input id={id} value={value} autoFocus={autoFocus} spellCheck={false} autoComplete="off" autoCapitalize="off"
          placeholder="Paste a pool address or DexScreener link" aria-invalid={error !== null} aria-describedby={error ? `${id}-error` : undefined}
          onChange={event => {
            setValue(event.target.value);
            setError(null);
          }}/>
        <button className="button primary" type="submit">Analyze <Arrow/></button>
      </div>
      {error && <p id={`${id}-error`} role="alert">{error}</p>}
    </form>
  );
}
