import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../providers/auth_provider.dart';
import '../../core/network/api_client.dart';
import '../../core/theme/app_theme.dart';

class PropertiesScreen extends ConsumerStatefulWidget {
  const PropertiesScreen({super.key});
  @override
  ConsumerState<PropertiesScreen> createState() => _PropertiesScreenState();
}

class _PropertiesScreenState extends ConsumerState<PropertiesScreen> {
  final _search = TextEditingController();
  List<dynamic> _items = [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _fetch();
  }

  Future<void> _fetch([String query = '']) async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final path = query.trim().isEmpty
          ? '/properties'
          : '/properties?city=${Uri.encodeComponent(query.trim())}';
      final resp = await ref.read(apiClientProvider).dio.get(path);
      setState(() => _items = (resp.data['data'] as List<dynamic>? ?? []));
    } catch (e) {
      setState(() => _error = ApiClient.extractError(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Explore Stays')),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
            child: TextField(
              controller: _search,
              decoration: InputDecoration(
                hintText: 'Search destination city...',
                suffixIcon: IconButton(
                    icon: const Icon(Icons.search),
                    onPressed: () => _fetch(_search.text)),
              ),
              onSubmitted: _fetch,
            ),
          ),
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : _error != null
                    ? Center(child: Text(_error!))
                    : ListView.builder(
                        padding: const EdgeInsets.symmetric(horizontal: 16),
                        itemCount: _items.length,
                        itemBuilder: (_, idx) {
                          final p = _items[idx] as Map<String, dynamic>;
                          return Card(
                            margin: const EdgeInsets.only(bottom: 12),
                            child: ListTile(
                              title: Text(p['name']?.toString() ?? '',
                                  style: const TextStyle(
                                      color: BrindhavanColors.forest,
                                      fontWeight: FontWeight.w600)),
                              subtitle: Text(
                                  '${p['city'] ?? ''}, ${p['state'] ?? ''} • From INR ${p['startingPrice'] ?? 'Quote'}'),
                              trailing: const Icon(Icons.arrow_forward_ios, size: 16),
                              onTap: () =>
                                  context.push('/properties/${p['slug']}'),
                            ),
                          );
                        },
                      ),
          ),
        ],
      ),
    );
  }
}

class PropertyDetailScreen extends ConsumerStatefulWidget {
  final String slug;
  const PropertyDetailScreen({super.key, required this.slug});
  @override
  ConsumerState<PropertyDetailScreen> createState() =>
      _PropertyDetailScreenState();
}

class _PropertyDetailScreenState extends ConsumerState<PropertyDetailScreen> {
  Map<String, dynamic>? _property;
  bool _loading = true;
  String? _message;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final resp =
          await ref.read(apiClientProvider).dio.get('/properties/${widget.slug}');
      setState(() => _property = resp.data['data'] as Map<String, dynamic>);
    } catch (e) {
      setState(() => _message = ApiClient.extractError(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final user = ref.watch(authProvider).user;
    if (_loading) {
      return const Scaffold(body: Center(child: CircularProgressIndicator()));
    }
    if (_property == null) {
      return Scaffold(
          appBar: AppBar(),
          body: Center(child: Text(_message ?? 'Property not found')));
    }
    final rooms = (_property!['roomTypes'] as List<dynamic>? ?? []);
    return Scaffold(
      appBar: AppBar(title: Text(_property!['name']?.toString() ?? '')),
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          Text(
              '${_property!['city'] ?? ''}, ${_property!['state'] ?? ''} • ${_property!['ownershipType'] == 'BRINDHAVAN_OWNED' ? 'Brindhavan Flagship' : 'Verified Partner'}',
              style: const TextStyle(color: BrindhavanColors.brass)),
          const SizedBox(height: 10),
          Text(_property!['description']?.toString() ?? ''),
          const SizedBox(height: 20),
          Text('Room Types', style: Theme.of(context).textTheme.titleLarge),
          const SizedBox(height: 10),
          ...rooms.map((raw) {
            final rt = raw as Map<String, dynamic>;
            return Card(
              margin: const EdgeInsets.only(bottom: 12),
              child: ListTile(
                title: Text(rt['name']?.toString() ?? ''),
                subtitle: Text(
                    'INR ${rt['basePrice']}/night • Max ${rt['maxOccupancy']} guests'),
                trailing: ElevatedButton(
                  onPressed: () {
                    if (user == null) {
                      context.push('/login');
                    } else {
                      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(
                          content: Text(
                              'Use active membership booking flow to lock physical rooms for your dates.')));
                    }
                  },
                  child: Text(user == null ? 'Sign In' : 'Book'),
                ),
              ),
            );
          }),
        ],
      ),
    );
  }
}
