'use client';

import { useMemo } from 'react';
import { createOptionalClient } from '@/utils/supabase/client';
import { supabaseConfigurationMessage } from '@/utils/supabase/config';

/** Stable browser client for client components; never throws on missing config. */
export function useBrowserSupabase() {
  return useMemo(() => ({
    supabase: createOptionalClient(),
    configurationMessage: supabaseConfigurationMessage(),
  }), []);
}
