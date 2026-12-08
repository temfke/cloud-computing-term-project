// Runtime settings. The deploy pipeline overwrites this file with values from
// Terraform outputs. None of them are secrets: they are public IDs and URLs.
window.APP_CONFIG = {
  apiBaseUrl: '', // Azure App Service, e.g. https://<app>.azurewebsites.net
  tenantId: '',   // Microsoft Entra tenant ID
  clientId: '',   // SPA app registration (client) ID
  apiScope: '',   // API scope, e.g. api://<api-client-id>/Photos.ReadWrite
};
