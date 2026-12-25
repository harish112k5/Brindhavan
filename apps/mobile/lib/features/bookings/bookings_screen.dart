import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../providers/auth_provider.dart';
import '../../core/network/api_client.dart';

class BookingsScreen extends ConsumerStatefulWidget {
  const BookingsScreen({super.key});
  @override
  ConsumerState<BookingsScreen> createState() => _BookingsScreenState();
}

class _BookingsScreenState extends ConsumerState<BookingsScreen> {
  List<dynamic> _bookings = [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    if (ref.read(authProvider).user == null) {
      setState(() => _loading = false);
      return;
    }
    try {
      final resp = await ref.read(apiClientProvider).dio.get('/bookings/me');
      setState(() => _bookings = (resp.data['data'] as List<dynamic>? ?? []));
    } catch (_) {}
    if (mounted) setState(() => _loading = false);
  }

  @override
  Widget build(BuildContext context) {
    final user = ref.watch(authProvider).user;
    if (user == null) {
      return Scaffold(
        appBar: AppBar(title: const Text('My Bookings')),
        body: Center(
          child: ElevatedButton(
            onPressed: () => context.push('/login'),
            child: const Text('Sign In to View Bookings'),
          ),
        ),
      );
    }
    return Scaffold(
      appBar: AppBar(title: const Text('My Bookings')),
      body: RefreshIndicator(
        onRefresh: _load,
        child: _loading
            ? const Center(child: CircularProgressIndicator())
            : _bookings.isEmpty
                ? ListView(
                    children: const [
                      SizedBox(height: 120),
                      Center(child: Text('No bookings yet.')),
                    ],
                  )
                : ListView.builder(
                    padding: const EdgeInsets.all(16),
                    itemCount: _bookings.length,
                    itemBuilder: (_, idx) {
                      final b = _bookings[idx] as Map<String, dynamic>;
                      return Card(
                        margin: const EdgeInsets.only(bottom: 12),
                        child: ListTile(
                          title: Text(
                            (b['property'] as Map<String, dynamic>?)?['name']
                                    ?.toString() ??
                                '',
                          ),
                          subtitle: Text(
                            '${b['bookingCode']} • ${b['status']} • ${b['checkInDate'].toString().substring(0, 10)}',
                          ),
                        ),
                      );
                    },
                  ),
      ),
    );
  }
}

class EventsScreen extends ConsumerStatefulWidget {
  const EventsScreen({super.key});
  @override
  ConsumerState<EventsScreen> createState() => _EventsScreenState();
}

class _EventsScreenState extends ConsumerState<EventsScreen> {
  List<dynamic> _events = [];
  bool _loading = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    if (ref.read(authProvider).user == null) return;
    setState(() => _loading = true);
    try {
      final resp =
          await ref.read(apiClientProvider).dio.get('/events/requests/me');
      setState(() => _events = (resp.data['data'] as List<dynamic>? ?? []));
    } catch (_) {}
    if (mounted) setState(() => _loading = false);
  }

  @override
  Widget build(BuildContext context) {
    final user = ref.watch(authProvider).user;
    return Scaffold(
      appBar: AppBar(title: const Text('Event Bookings')),
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          Text('Weddings, Beach Parties & Traditional Functions',
              style: Theme.of(context).textTheme.titleLarge),
          const SizedBox(height: 10),
          const Text(
            'Active event-eligible members can track requests and accept versioned quotations directly from Brindhavan.',
          ),
          const SizedBox(height: 16),
          if (user == null)
            ElevatedButton(
              onPressed: () => context.push('/login'),
              child: const Text('Sign In to View Event Requests'),
            )
          else if (_loading)
            const Center(child: CircularProgressIndicator())
          else if (_events.isEmpty)
            const Text('No event requests submitted yet.')
          else
            ..._events.map((raw) {
              final e = raw as Map<String, dynamic>;
              return Card(
                margin: const EdgeInsets.only(bottom: 10),
                child: ListTile(
                  title: Text('${e['eventType']} — ${e['requestCode']}'),
                  subtitle: Text(
                      '${e['status']} • ${e['eventDate'].toString().substring(0, 10)}'),
                ),
              );
            }),
        ],
      ),
    );
  }
}

class ProfileScreen extends ConsumerStatefulWidget {
  const ProfileScreen({super.key});
  @override
  ConsumerState<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends ConsumerState<ProfileScreen> {
  final _topic = TextEditingController(text: 'General Support');
  final _message = TextEditingController();
  String? _feedback;

  @override
  void dispose() {
    _topic.dispose();
    _message.dispose();
    super.dispose();
  }

  Future<void> _sendCallback() async {
    final user = ref.read(authProvider).user;
    try {
      await ref.read(apiClientProvider).dio.post('/support/callbacks', data: {
        'fullName': user?.fullName ?? 'Mobile Guest',
        'phone': '+919000000000',
        'email': user?.email,
        'topic': _topic.text.trim(),
        'message': _message.text.trim(),
      });
      setState(() => _feedback = 'Callback request received by Brindhavan.');
      _message.clear();
    } catch (e) {
      setState(() => _feedback = ApiClient.extractError(e));
    }
  }

  @override
  Widget build(BuildContext context) {
    final user = ref.watch(authProvider).user;
    return Scaffold(
      appBar: AppBar(title: const Text('Profile & Support')),
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          if (user != null) ...[
            ListTile(
              leading: const CircleAvatar(child: Icon(Icons.person)),
              title: Text(user.fullName),
              subtitle: Text(user.email),
            ),
            const Divider(),
            ListTile(
              leading: const Icon(Icons.card_membership),
              title: const Text('Individual Membership'),
              onTap: () => context.push('/membership'),
            ),
            ListTile(
              leading: const Icon(Icons.logout, color: Colors.redAccent),
              title: const Text('Sign Out'),
              onTap: () => ref.read(authProvider.notifier).logout(),
            ),
          ] else
            ElevatedButton(
              onPressed: () => context.push('/login'),
              child: const Text('Sign In / Register'),
            ),
          const SizedBox(height: 24),
          Text('Request a Callback',
              style: Theme.of(context).textTheme.titleLarge),
          const SizedBox(height: 10),
          TextField(
              controller: _topic,
              decoration: const InputDecoration(labelText: 'Topic')),
          const SizedBox(height: 10),
          TextField(
              controller: _message,
              maxLines: 3,
              decoration: const InputDecoration(labelText: 'Message')),
          const SizedBox(height: 12),
          ElevatedButton(
              onPressed: _sendCallback, child: const Text('Submit Enquiry')),
          if (_feedback != null)
            Padding(
              padding: const EdgeInsets.only(top: 10),
              child: Text(_feedback!),
            ),
        ],
      ),
    );
  }
}
