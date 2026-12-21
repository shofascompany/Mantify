// Mantify's Supabase project address and publishable (anon) key, baked in so accounts work in every
// build - the phone app and the web app - with no extra setup. This key is MEANT to live in client
// apps: the database's row-level security (supabase/setup.sql) is what protects each person's data.
// It is NOT the secret / service_role key - never put that here.
//
// .env (VITE_SUPABASE_URL / VITE_SUPABASE_KEY) still wins when present. To point Mantify at another
// project, change .env and run: node scripts/make-supabase-config.mjs  (or just edit the two lines).
export const SUPABASE_URL = 'https://drzumbyhjndmhxdkrpxy.supabase.co';
export const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRyenVtYnloam5kbWh4ZGtycHh5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODcyMzI2OTcsImV4cCI6MjEwMjgwODY5N30.fyySDIULOzvbHZpqCC7WBNLeX-ihAprRO0Pvm0a-Ovg';
