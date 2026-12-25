import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../providers/auth_provider.dart';
import '../../core/theme/app_theme.dart';
import 'package:go_router/go_router.dart';

class LoginScreen extends ConsumerStatefulWidget {
  const LoginScreen({super.key});
  @override
  ConsumerState<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends ConsumerState<LoginScreen> {
  final _email = TextEditingController();
  final _password = TextEditingController();

  @override
  void dispose() {
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final auth = ref.watch(authProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('Sign In')),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(24),
          children: [
            Text('Welcome back to Brindhavan',
                style: Theme.of(context).textTheme.headlineMedium),
            const SizedBox(height: 8),
            const Text(
              'Access your individual membership, bookings, and curated events.',
              style: TextStyle(color: BrindhavanColors.mutedText),
            ),
            const SizedBox(height: 24),
            if (auth.error != null)
              Container(
                margin: const EdgeInsets.only(bottom: 16),
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: const Color(0xFFFFF1F2),
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: const Color(0xFFFECDD3)),
                ),
                child: Text(auth.error!,
                    style: const TextStyle(color: Color(0xFF9F1239))),
              ),
            TextField(
              controller: _email,
              keyboardType: TextInputType.text,
              decoration: const InputDecoration(
                labelText: 'Email, Phone, or Member / Investor ID',
                hintText: 'email, +91..., BRV-..., or INV-...',
              ),
            ),
            const SizedBox(height: 16),
            TextField(
              controller: _password,
              obscureText: true,
              decoration: const InputDecoration(labelText: 'Password'),
            ),
            const SizedBox(height: 24),
            ElevatedButton(
              onPressed: auth.loading
                  ? null
                  : () async {
                      final ok = await ref
                          .read(authProvider.notifier)
                          .login(_email.text.trim(), _password.text);
                      if (ok && context.mounted) context.go('/home');
                    },
              child: Text(auth.loading ? 'Signing in...' : 'Sign In'),
            ),
            TextButton(
              onPressed: () => context.push('/register'),
              child: const Text('New to Brindhavan? Create an Account'),
            ),
          ],
        ),
      ),
    );
  }
}

class RegisterScreen extends ConsumerStatefulWidget {
  const RegisterScreen({super.key});
  @override
  ConsumerState<RegisterScreen> createState() => _RegisterScreenState();
}

class _RegisterScreenState extends ConsumerState<RegisterScreen> {
  final _name = TextEditingController();
  final _email = TextEditingController();
  final _phone = TextEditingController();
  final _password = TextEditingController();

  @override
  void dispose() {
    _name.dispose();
    _email.dispose();
    _phone.dispose();
    _password.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final auth = ref.watch(authProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('Create Account')),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(24),
          children: [
            Text('Join Brindhavan',
                style: Theme.of(context).textTheme.headlineMedium),
            const SizedBox(height: 20),
            if (auth.error != null)
              Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: Text(auth.error!,
                    style: const TextStyle(color: Colors.redAccent)),
              ),
            TextField(
                controller: _name,
                decoration: const InputDecoration(labelText: 'Full Name')),
            const SizedBox(height: 14),
            TextField(
                controller: _email,
                keyboardType: TextInputType.emailAddress,
                decoration: const InputDecoration(labelText: 'Email Address')),
            const SizedBox(height: 14),
            TextField(
                controller: _phone,
                keyboardType: TextInputType.phone,
                decoration: const InputDecoration(labelText: 'Mobile Number')),
            const SizedBox(height: 14),
            TextField(
                controller: _password,
                obscureText: true,
                decoration: const InputDecoration(labelText: 'Password')),
            const SizedBox(height: 24),
            ElevatedButton(
              onPressed: auth.loading
                  ? null
                  : () async {
                      final ok = await ref.read(authProvider.notifier).register(
                            fullName: _name.text.trim(),
                            email: _email.text.trim(),
                            phone: _phone.text.trim(),
                            password: _password.text,
                          );
                      if (ok && context.mounted) context.go('/membership');
                    },
              child: Text(auth.loading ? 'Creating...' : 'Create Account'),
            ),
          ],
        ),
      ),
    );
  }
}
