export const environment = {
  production: false,
  gemini: {
    apiKey: '',
    models: {
      chat: 'your-chat-model',
      builder: 'your-builder-model',
    },
    apiBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    useGoogleSearchByDefault: true,
  },
};
