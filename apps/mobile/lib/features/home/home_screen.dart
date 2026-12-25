import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../providers/auth_provider.dart';
import '../../core/theme/app_theme.dart';

class HomeScreen extends ConsumerStatefulWidget {
  const HomeScreen({super.key});
  @override
  ConsumerState<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends ConsumerState<HomeScreen> {
  List<dynamic> _featured = [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final resp = await ref
          .read(apiClientProvider)
          .dio
          .get('/properties?featured=true&limit=6');
      setState(() => _featured = (resp.data['data'] as List<dynamic>? ?? []));
    } catch (_) {
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final user = ref.watch(authProvider).user;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Brindhavan'),
        actions: [
          TextButton(
            onPressed: () =>
                context.push(user == null ? '/login' : '/membership'),
            child: Text(
              user == null ? 'Sign In' : 'Membership',
              style: const TextStyle(color: BrindhavanColors.forest),
            ),
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            Container(
              padding: const EdgeInsets.all(22),
              decoration: BoxDecoration(
                color: BrindhavanColors.forest,
                borderRadius: BorderRadius.circular(18),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text(
                    'PRIVATE MEMBERSHIP SANCTUARY',
                    style: TextStyle(
                      color: Color(0xFFD4AC6E),
                      fontSize: 11,
                      letterSpacing: 1.6,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: 10),
                  const Text(
                    'Curated Resorts, Villas & Celebrations',
                    style: TextStyle(
                      color: Colors.white,
                      fontSize: 24,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: 8),
                  const Text(
                    'Individual non-transferable membership unlocks instant room confirmations and event quotations.',
                    style: TextStyle(color: Color(0xFFD6D3D1), fontSize: 13),
                  ),
                  const SizedBox(height: 16),
                  ElevatedButton(
                    style: ElevatedButton.styleFrom(
                        backgroundColor: BrindhavanColors.brass),
                    onPressed: () => context.go('/explore'),
                    child: const Text('Explore Stays'),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 24),
            Text('Featured Retreats',
                style: Theme.of(context).textTheme.titleLarge),
            const SizedBox(height: 12),
            if (_loading)
              const Center(
                  child: Padding(
                      padding: EdgeInsets.all(24),
                      child: CircularProgressIndicator()))
            else if (_featured.isEmpty)
              const Text(
                'Connect the Brindhavan API server to view live featured properties.',
                style: TextStyle(color: BrindhavanColors.mutedText),
              )
            else
              ..._featured.map((raw) {
                final p = raw as Map<String, dynamic>;
                return Card(
                  margin: const EdgeInsets.only(bottom: 14),
                  clipBehavior: Clip.antiAlias,
                  shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(14)),
                  child: ListTile(
                    contentPadding: const EdgeInsets.all(16),
                    title: Text(p['name']?.toString() ?? '',
                        style: const TextStyle(
                            fontWeight: FontWeight.w600,
                            color: BrindhavanColors.forest)),
                    subtitle: Text(
                        '${p['city'] ?? ''}, ${p['state'] ?? ''} • ${p['ownershipType'] == 'BRINDHAVAN_OWNED' ? 'Flagship' : 'Partner'}'),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: () => context.push('/properties/${p['slug']}'),
                  ),
                );
              }),
          ],
        ),
      ),
    );
  }
}
