import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import '../../config/app_config.dart';

class TokenStorage {
  static const _accessKey = 'brv_access_token';
  static const _refreshKey = 'brv_refresh_token';
  final FlutterSecureStorage _storage = const FlutterSecureStorage();

  Future<String?> getAccessToken() => _storage.read(key: _accessKey);
  Future<String?> getRefreshToken() => _storage.read(key: _refreshKey);

  Future<void> saveTokens(String accessToken, String refreshToken) async {
    await _storage.write(key: _accessKey, value: accessToken);
    await _storage.write(key: _refreshKey, value: refreshToken);
  }

  Future<void> clear() async {
    await _storage.delete(key: _accessKey);
    await _storage.delete(key: _refreshKey);
  }
}

class ApiClient {
  final Dio dio;
  final TokenStorage tokenStorage;
  bool _isRefreshing = false;

  ApiClient({required this.tokenStorage})
      : dio = Dio(BaseOptions(
          baseUrl: AppConfig.apiBaseUrl,
          connectTimeout: const Duration(seconds: 15),
          receiveTimeout: const Duration(seconds: 15),
          headers: {'Content-Type': 'application/json'},
        )) {
    dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) async {
          final token = await tokenStorage.getAccessToken();
          if (token != null && token.isNotEmpty) {
            options.headers['Authorization'] = 'Bearer $token';
          }
          handler.next(options);
        },
        onError: (err, handler) async {
          if (err.response?.statusCode == 401 &&
              !_isRefreshing &&
              !err.requestOptions.path.contains('/auth/')) {
            _isRefreshing = true;
            try {
              final refresh = await tokenStorage.getRefreshToken();
              if (refresh != null) {
                final resp = await Dio(BaseOptions(baseUrl: AppConfig.apiBaseUrl))
                    .post('/auth/refresh', data: {'refreshToken': refresh});
                final data = resp.data['data'] as Map<String, dynamic>;
                await tokenStorage.saveTokens(
                  data['accessToken'] as String,
                  data['refreshToken'] as String,
                );
                err.requestOptions.headers['Authorization'] =
                    'Bearer ${data['accessToken']}';
                final retry = await dio.fetch(err.requestOptions);
                return handler.resolve(retry);
              }
            } catch (_) {
              await tokenStorage.clear();
            } finally {
              _isRefreshing = false;
            }
          }
          handler.next(err);
        },
      ),
    );
  }

  static String extractError(Object err) {
    if (err is DioException) {
      final body = err.response?.data;
      if (body is Map<String, dynamic>) {
        final error = body['error'];
        if (error is Map<String, dynamic> && error['message'] != null) {
          return error['message'].toString();
        }
      }
      return err.message ?? 'Network request failed';
    }
    return err.toString();
  }
}
