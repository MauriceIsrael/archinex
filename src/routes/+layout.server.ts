/**
 * Root layout server load — Forward session from locals to client.
 */

import type { LayoutServerLoad } from './$types';
import { waitLocale } from '$lib/i18n';

export const load: LayoutServerLoad = async (event) => {
  // Ensure i18n is ready (still needed here for SSR translations)
  await waitLocale();

  // Return session already populated by src/hooks.server.ts
  const nautobotPublicUrl = (
    process.env.NAUTOBOT_PUBLIC_URL ||
    process.env.NAUTOBOT_URL ||
    'http://localhost:8080'
  ).replace(/\/+$/, '');
  const docEnginePublicUrl = (
    process.env.DOCUMENT_ENGINE_PUBLIC_URL ||
    process.env.DOCUMENT_ENGINE_URL ||
    'http://localhost:3001'
  ).replace(/\/+$/, '');
  const ipfmPublicUrl = (
    process.env.IPFM_PUBLIC_URL ||
    process.env.IPFM_URL ||
    'http://localhost:8001'
  ).replace(/\/+$/, '');

  return {
    session: event.locals.session,
    serviceUrls: {
      nautobotPublicUrl,
      docEnginePublicUrl,
      ipfmPublicUrl
    }
  };
};
