import { createClient } from '@supabase/supabase-js';
import { criarFetchComTempoLimite } from './conexao';

export const SUPABASE_URL = 'https://dmwefcngefeonxuukwdl.supabase.co';
export const PUBLIC_KEY = 'sb_publishable_j3AShmEr6aEWjqBv2rruhw_5EE4NnOt';
// Do not read the old VITE_* key variables: their values may contain a leaked
// administrative key and Vite would inline it even if runtime code rejected it.
// Toda chamada tem tempo limite: sem sinal, o app não fica preso esperando para sempre.
export const supabase = createClient(SUPABASE_URL, PUBLIC_KEY, {
  global: { fetch: criarFetchComTempoLimite() }
});
