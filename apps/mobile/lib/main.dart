import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'core/theme/app_theme.dart';
import 'routes/app_router.dart';

void main() {
  runApp(const ProviderScope(child: BrindhavanApp()));
}

class BrindhavanApp extends StatelessWidget {
  const BrindhavanApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp.router(
      title: 'Brindhavan',
      debugShowCheckedModeBanner: false,
      theme: buildBrindhavanTheme(),
      routerConfig: appRouter,
    );
  }
}
