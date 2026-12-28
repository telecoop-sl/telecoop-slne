// TELECOOP SLNE Web App Configuration
// - READ_API_URL: Fast parallel reads from Supabase Edge Function (ap-southeast-1).
// - API_URL: New Supabase-bridged Apps Script Web App (/exec) owned by telecoop.sl@gmail.com (writes -> Google Sheets -> instant Supabase sync).
//   Old backup Apps Script URL (rollback if ever needed):
//   "https://script.google.com/macros/s/AKfycbyNg45G7p7Cj1KDu3UY0U76Wnwb6I1IV3MlKKeIGzgqhbMGgyQgbuRfgTnp7MfIbX3YQw/exec"
window.CONFIG = {
  READ_API_URL: "https://jqsoesguovgznfifykiu.supabase.co/functions/v1/telecoop-read",
  API_URL: "https://script.google.com/macros/s/AKfycbyicB79uYbSptKNLJHQLA9ry-SYYcIo-MiQAZp_puy1W64COTSUsI1N9KtcRk5Inui7/exec",
  // Standalone auth web app /exec URL (created from AUTH_CODE.gs).
  AUTH_URL: "https://script.google.com/macros/s/AKfycbyTkLpxubC9OwcgdkVFFBZcAJxGXG39QK675wV0Jcbxabai3DCu8ALSaObSN1TEDY4k/exec"
};
