import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import '../features/home/home_screen.dart';
import '../features/properties/properties_screen.dart';
import '../features/membership/membership_screen.dart';
import '../features/bookings/bookings_screen.dart';
import '../features/auth/auth_screens.dart';
import '../features/role_portals/role_portal_screens.dart';
import '../core/theme/app_theme.dart';

final appRouter = GoRouter(
  initialLocation: '/home',
  routes: [
    ShellRoute(
      builder: (context, state, child) => _MainShell(child: child),
      routes: [
        GoRoute(path: '/home', builder: (_, __) => const HomeScreen()),
        GoRoute(path: '/explore', builder: (_, __) => const PropertiesScreen()),
        GoRoute(path: '/bookings', builder: (_, __) => const BookingsScreen()),
        GoRoute(path: '/events', builder: (_, __) => const EventsScreen()),
        GoRoute(path: '/profile', builder: (_, __) => const ProfileScreen()),
      ],
    ),
    GoRoute(
      path: '/properties/:slug',
      builder: (_, state) =>
          PropertyDetailScreen(slug: state.pathParameters['slug']!),
    ),
    GoRoute(
        path: '/membership', builder: (_, __) => const MembershipScreen()),
    GoRoute(
        path: '/owner',
        builder: (_, __) => const OwnerDashboardMobileScreen()),
    GoRoute(
        path: '/investor',
        builder: (_, __) => const InvestorDashboardMobileScreen()),
    GoRoute(path: '/login', builder: (_, __) => const LoginScreen()),
    GoRoute(path: '/register', builder: (_, __) => const RegisterScreen()),
  ],
);

class _MainShell extends StatelessWidget {
  final Widget child;
  const _MainShell({required this.child});

  static const _tabs = ['/home', '/explore', '/bookings', '/events', '/profile'];

  int _indexOf(BuildContext context) {
    final loc = GoRouterState.of(context).uri.path;
    final i = _tabs.indexWhere((t) => loc.startsWith(t));
    return i < 0 ? 0 : i;
  }

  @override
  Widget build(BuildContext context) {
    final current = _indexOf(context);
    return Scaffold(
      body: child,
      bottomNavigationBar: NavigationBar(
        selectedIndex: current,
        indicatorColor: BrindhavanColors.linen,
        onDestinationSelected: (idx) => context.go(_tabs[idx]),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.home_outlined), label: 'Home'),
          NavigationDestination(icon: Icon(Icons.search), label: 'Explore'),
          NavigationDestination(
              icon: Icon(Icons.calendar_today_outlined), label: 'Bookings'),
          NavigationDestination(icon: Icon(Icons.celebration_outlined), label: 'Events'),
          NavigationDestination(icon: Icon(Icons.person_outline), label: 'Profile'),
        ],
      ),
    );
  }
}
