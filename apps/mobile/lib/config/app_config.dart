class AppConfig {
  static const String appName = 'Brindhavan';
  // Override at build time: --dart-define=API_BASE_URL=https://api.yourdomain.com/api/v1
  // Android emulator maps host localhost to 10.0.2.2
  static const String apiBaseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'http://10.0.2.2:4000/api/v1',
  );
}
