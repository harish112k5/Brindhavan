import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../providers/auth_provider.dart';
import '../../core/network/api_client.dart';
import '../../core/theme/app_theme.dart';

class OwnerDashboardMobileScreen extends ConsumerStatefulWidget {
  const OwnerDashboardMobileScreen({super.key});
  @override
  ConsumerState<OwnerDashboardMobileScreen> createState() =>
      _OwnerDashboardMobileScreenState();
}

class _OwnerDashboardMobileScreenState
    extends ConsumerState<OwnerDashboardMobileScreen> {
  Map<String, dynamic>? _dashboard;
  List<dynamic> _properties = [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final dio = ref.read(apiClientProvider).dio;
    try {
      final d = await dio.get('/owners/dashboard');
      final p = await dio.get('/owners/properties');
      setState(() {
        _dashboard = d.data['data'] as Map<String, dynamic>;
        _properties = (p.data['data'] as List<dynamic>? ?? []);
      });
    } catch (e) {
      setState(() => _error = ApiClient.extractError(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) {
      return const Scaffold(body: Center(child: CircularProgressIndicator()));
    }
    return Scaffold(
      appBar: AppBar(title: const Text('Owner Dashboard')),
      body: _error != null
          ? Center(child: Padding(padding: const EdgeInsets.all(20), child: Text(_error!)))
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView(
                padding: const EdgeInsets.all(20),
                children: [
                  Container(
                    padding: const EdgeInsets.all(18),
                    decoration: BoxDecoration(
                      color: BrindhavanColors.forest,
                      borderRadius: BorderRadius.circular(14),
                    ),
                    child: Text(
                      'Status: ${_dashboard?['ownerStatus']}\n'
                      'Properties: ${_dashboard?['properties']?['total']} '
                      '(Published: ${_dashboard?['properties']?['published']})\n'
                      'Net Earnings: INR ${_dashboard?['earnings']?['netOwnerEarnings']}',
                      style: const TextStyle(color: Colors.white, height: 1.6),
                    ),
                  ),
                  const SizedBox(height: 20),
                  Text('My Properties',
                      style: Theme.of(context).textTheme.titleLarge),
                  const SizedBox(height: 10),
                  ..._properties.map((raw) {
                    final p = raw as Map<String, dynamic>;
                    return Card(
                      margin: const EdgeInsets.only(bottom: 10),
                      child: ListTile(
                        title: Text(p['name']?.toString() ?? ''),
                        subtitle: Text('${p['city'] ?? ''} • ${p['status']}'),
                      ),
                    );
                  }),
                ],
              ),
            ),
    );
  }
}

class InvestorDashboardMobileScreen extends ConsumerStatefulWidget {
  const InvestorDashboardMobileScreen({super.key});
  @override
  ConsumerState<InvestorDashboardMobileScreen> createState() =>
      _InvestorDashboardMobileScreenState();
}

class _InvestorDashboardMobileScreenState
    extends ConsumerState<InvestorDashboardMobileScreen> {
  Map<String, dynamic>? _data;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final resp =
          await ref.read(apiClientProvider).dio.get('/investors/dashboard');
      setState(() => _data = resp.data['data'] as Map<String, dynamic>);
    } catch (e) {
      setState(() => _error = ApiClient.extractError(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) {
      return const Scaffold(body: Center(child: CircularProgressIndicator()));
    }
    return Scaffold(
      appBar: AppBar(title: const Text('Investor Portfolio')),
      body: _error != null
          ? Center(child: Padding(padding: const EdgeInsets.all(20), child: Text(_error!)))
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView(
                padding: const EdgeInsets.all(20),
                children: [
                  if (_data?['collectionEnabled'] == false)
                    Container(
                      margin: const EdgeInsets.only(bottom: 14),
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: const Color(0xFFFEF3C7),
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: const Text(
                        'Live investment collection is disabled pending legal review.',
                        style: TextStyle(color: Color(0xFF92400E), fontSize: 12),
                      ),
                    ),
                  Container(
                    padding: const EdgeInsets.all(18),
                    decoration: BoxDecoration(
                      color: BrindhavanColors.forest,
                      borderRadius: BorderRadius.circular(14),
                    ),
                    child: Text(
                      'Investor: ${_data?['investor']?['investorCode']} (${_data?['investor']?['status']})\n'
                      'Principal: INR ${_data?['summary']?['totalInvestedPrincipal']}\n'
                      'Projected Simple Interest: INR ${_data?['summary']?['projectedInterest']}\n'
                      'Interest Received: INR ${_data?['summary']?['interestReceived']}',
                      style: const TextStyle(color: Colors.white, height: 1.6),
                    ),
                  ),
                ],
              ),
            ),
    );
  }
}
