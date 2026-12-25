import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

class BrindhavanColors {
  static const Color ivory = Color(0xFFFAF8F5);
  static const Color linen = Color(0xFFF3EFE9);
  static const Color forest = Color(0xFF133C35);
  static const Color forestDark = Color(0xFF0D2A25);
  static const Color brass = Color(0xFFB88A44);
  static const Color slateText = Color(0xFF1F2937);
  static const Color mutedText = Color(0xFF6B7280);
}

ThemeData buildBrindhavanTheme() {
  final base = ThemeData(
    useMaterial3: true,
    scaffoldBackgroundColor: BrindhavanColors.ivory,
    colorScheme: ColorScheme.fromSeed(
      seedColor: BrindhavanColors.forest,
      primary: BrindhavanColors.forest,
      secondary: BrindhavanColors.brass,
      surface: Colors.white,
    ),
  );

  return base.copyWith(
    textTheme: GoogleFonts.interTextTheme(base.textTheme).copyWith(
      headlineMedium: GoogleFonts.playfairDisplay(
        color: BrindhavanColors.forest,
        fontWeight: FontWeight.w600,
      ),
      titleLarge: GoogleFonts.playfairDisplay(
        color: BrindhavanColors.forest,
        fontWeight: FontWeight.w600,
      ),
    ),
    appBarTheme: const AppBarTheme(
      backgroundColor: BrindhavanColors.ivory,
      foregroundColor: BrindhavanColors.forest,
      elevation: 0,
      centerTitle: false,
    ),
    elevatedButtonTheme: ElevatedButtonThemeData(
      style: ElevatedButton.styleFrom(
        backgroundColor: BrindhavanColors.forest,
        foregroundColor: Colors.white,
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 14),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Colors.white,
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(10),
        borderSide: const BorderSide(color: Color(0xFFD6D3D1)),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(10),
        borderSide: const BorderSide(color: BrindhavanColors.forest, width: 1.5),
      ),
    ),
  );
}
