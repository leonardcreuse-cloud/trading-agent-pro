'use client';

import { createContext, useContext } from 'react';
import type { Allow, RenderOut, RenderReq } from './useEngine';

export interface EngineApi {
  renderThumb: (req: RenderReq, page: number, crop?: { x: number; y: number; w: number; h: number }, allow?: Allow) => Promise<RenderOut>;
}
export const EngineContext = createContext<EngineApi | null>(null);
export function useEngineApi(): EngineApi {
  const c = useContext(EngineContext);
  if (!c) throw new Error('EngineContext manquant');
  return c;
}
