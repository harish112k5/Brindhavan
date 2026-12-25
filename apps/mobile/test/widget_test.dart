import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:brindhavan_mobile/main.dart';

void main() {
  testWidgets('Brindhavan app renders home navigation shell', (tester) async {
    await tester.pumpWidget(const ProviderScope(child: BrindhavanApp()));
    await tester.pump();
    expect(find.text('Brindhavan'), findsWidgets);
    expect(find.text('Explore'), findsOneWidget);
    expect(find.text('Bookings'), findsOneWidget);
  });
}
