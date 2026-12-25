import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../providers/auth_provider.dart';
import '../../core/network/api_client.dart';
import '../../core/theme/app_theme.dart';

class MembershipScreen extends ConsumerStatefulWidget {
  const MembershipScreen({super.key});
  @override
  ConsumerState<MembershipScreen> createState() => _MembershipScreenState();
}

class _MembershipScreenState extends ConsumerState<MembershipScreen> {
  List<dynamic> _plans = [];
  Map<String, dynamic>? _active;
  bool _loading = true;
  String? _statusMsg;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final dio = ref.read(apiClientProvider).dio;
    try {
      final pResp = await dio.get('/membership/plans');
      _plans = (pResp.data['data'] as List<dynamic>? ?? []);
      if (ref.read(authProvider).user != null) {
        final mResp = await dio.get('/membership/me');
        _active = mResp.data['data'] as Map<String, dynamic>?;
      }
    } catch (_) {}
    if (mounted) setState(() => _loading = false);
  }

  Future<void> _purchase(String planId) async {
    if (ref.read(authProvider).user == null) {
      context.push('/login');
      return;
    }
    try {
      final dio = ref.read(apiClientProvider).dio;
      final purchaseResp =
          await dio.post('/membership/purchase', data: {'planId': planId});
      final purchaseId = purchaseResp.data['data']['id'];
      final payResp = await dio.post('/payments/initiate', data: {
        'purpose': 'MEMBERSHIP_PURCHASE',
        'membershipPurchaseId': purchaseId,
      });
      setState(() => _statusMsg =
          'Order ${payResp.data['data']['payment']['providerOrderId']} created. Activation happens strictly after verified webhook.');
    } catch (e) {
      setState(() => _statusMsg = ApiClient.extractError(e));
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) {
      return const Scaffold(body: Center(child: CircularProgressIndicator()));
    }
    return Scaffold(
      appBar: AppBar(title: const Text('Individual Membership')),
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          if (_active != null)
            Container(
              padding: const EdgeInsets.all(18),
              margin: const EdgeInsets.only(bottom: 18),
              decoration: BoxDecoration(
                color: BrindhavanColors.forest,
                borderRadius: BorderRadius.circular(14),
              ),
              child: Text(
                'Active: ${_active!['membershipNumber']} (Non-transferable)\nStatus: ${_active!['status']}',
                style: const TextStyle(color: Colors.white, height: 1.5),
              ),
            ),
          if (_statusMsg != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 14),
              child: Text(_statusMsg!,
                  style: const TextStyle(color: BrindhavanColors.forest)),
            ),
          ..._plans.map((raw) {
            final plan = raw as Map<String, dynamic>;
            return Card(
              margin: const EdgeInsets.only(bottom: 14),
              child: Padding(
                padding: const EdgeInsets.all(18),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(plan['name']?.toString() ?? '',
                        style: Theme.of(context).textTheme.titleLarge),
                    const SizedBox(height: 6),
                    Text(plan['description']?.toString() ?? ''),
                    const SizedBox(height: 10),
                    Text(
                      '${plan['currency']} ${plan['price']} / ${plan['durationDays']} days',
                      style: const TextStyle(
                          fontWeight: FontWeight.w700,
                          color: BrindhavanColors.forest),
                    ),
                    const SizedBox(height: 12),
                    ElevatedButton(
                      onPressed: () => _purchase(plan['id'].toString()),
                      child: const Text('Select Plan'),
                    ),
                  ],
                ),
              ),
            );
          }),
        ],
      ),
    );
  }
}
