import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../core/network/api_client.dart';

final tokenStorageProvider = Provider<TokenStorage>((ref) => TokenStorage());
final apiClientProvider = Provider<ApiClient>(
  (ref) => ApiClient(tokenStorage: ref.watch(tokenStorageProvider)),
);

class AuthUser {
  final String id;
  final String email;
  final String fullName;
  final List<String> roles;

  AuthUser({
    required this.id,
    required this.email,
    required this.fullName,
    required this.roles,
  });

  factory AuthUser.fromJson(Map<String, dynamic> json) => AuthUser(
        id: json['id'] as String,
        email: json['email'] as String,
        fullName: json['fullName'] as String,
        roles: (json['roles'] as List<dynamic>? ?? [])
            .map((e) => e.toString())
            .toList(),
      );
}

class AuthState {
  final AuthUser? user;
  final bool loading;
  final bool initialized;
  final String? error;

  const AuthState({
    this.user,
    this.loading = false,
    this.initialized = false,
    this.error,
  });

  AuthState copyWith({
    AuthUser? user,
    bool? loading,
    bool? initialized,
    String? error,
    bool clearUser = false,
  }) =>
      AuthState(
        user: clearUser ? null : (user ?? this.user),
        loading: loading ?? this.loading,
        initialized: initialized ?? this.initialized,
        error: error,
      );
}

class AuthNotifier extends StateNotifier<AuthState> {
  final ApiClient api;
  final TokenStorage storage;

  AuthNotifier(this.api, this.storage) : super(const AuthState()) {
    bootstrap();
  }

  Future<void> bootstrap() async {
    final token = await storage.getAccessToken();
    if (token == null) {
      state = state.copyWith(initialized: true);
      return;
    }
    try {
      final resp = await api.dio.get('/auth/me');
      final user = AuthUser.fromJson(resp.data['data'] as Map<String, dynamic>);
      state = state.copyWith(user: user, initialized: true);
    } catch (_) {
      await storage.clear();
      state = state.copyWith(clearUser: true, initialized: true);
    }
  }

  Future<bool> login(String identifier, String password) async {
    state = state.copyWith(loading: true, error: null);
    try {
      final resp = await api.dio.post('/auth/login', data: {
        'identifier': identifier.trim(),
        'password': password,
      });
      final data = resp.data['data'] as Map<String, dynamic>;
      await storage.saveTokens(
        data['accessToken'] as String,
        data['refreshToken'] as String,
      );
      state = state.copyWith(
        user: AuthUser.fromJson(data['user'] as Map<String, dynamic>),
        loading: false,
        initialized: true,
      );
      return true;
    } catch (e) {
      state = state.copyWith(loading: false, error: ApiClient.extractError(e));
      return false;
    }
  }

  Future<bool> register({
    required String fullName,
    required String email,
    required String phone,
    required String password,
  }) async {
    state = state.copyWith(loading: true, error: null);
    try {
      final resp = await api.dio.post('/auth/register', data: {
        'fullName': fullName,
        'email': email,
        'phone': phone,
        'password': password,
      });
      final data = resp.data['data'] as Map<String, dynamic>;
      await storage.saveTokens(
        data['accessToken'] as String,
        data['refreshToken'] as String,
      );
      state = state.copyWith(
        user: AuthUser.fromJson(data['user'] as Map<String, dynamic>),
        loading: false,
        initialized: true,
      );
      return true;
    } catch (e) {
      state = state.copyWith(loading: false, error: ApiClient.extractError(e));
      return false;
    }
  }

  Future<void> logout() async {
    try {
      await api.dio.post('/auth/logout');
    } catch (_) {}
    await storage.clear();
    state = const AuthState(initialized: true);
  }
}

final authProvider = StateNotifierProvider<AuthNotifier, AuthState>(
  (ref) => AuthNotifier(
    ref.watch(apiClientProvider),
    ref.watch(tokenStorageProvider),
  ),
);
