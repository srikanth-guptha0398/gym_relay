"use client";

import { useRef } from "react";
import { switchGymAction } from "../app/(app)/actions";

export function GymSwitcher({ gyms, current }: { gyms: { gymId: string; gymName: string }[]; current: string }) {
  const form = useRef<HTMLFormElement>(null);
  return (
    <form ref={form} action={switchGymAction}>
      <label className="sr-only" htmlFor="gym-switch" style={{ position: "absolute", left: -999 }}>
        Gym
      </label>
      <select id="gym-switch" name="gymId" defaultValue={current} onChange={() => form.current?.requestSubmit()} style={{ minHeight: 36, padding: "4px 8px" }}>
        {gyms.map((g) => (
          <option key={g.gymId} value={g.gymId}>
            {g.gymName}
          </option>
        ))}
      </select>
    </form>
  );
}
