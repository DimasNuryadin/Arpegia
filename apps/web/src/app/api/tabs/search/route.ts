import { NextRequest, NextResponse } from "next/server";
import { searchOnlineTabs, ONLINE_TAB_DATABASE } from "../../../../lib/online-tabs";

/**
 * GET /api/tabs/search?q=...&category=...&difficulty=...
 * Real-time API endpoint for searching online guitar tabs & scores.
 */
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const q = searchParams.get("q") || "";
    const category = searchParams.get("category") || "all";
    const difficulty = searchParams.get("difficulty") || "all";
    const format = searchParams.get("format") || "all";

    const results = searchOnlineTabs(q, {
      category,
      difficulty,
      format,
    });

    return NextResponse.json({
      success: true,
      query: q,
      total: results.length,
      databaseSize: ONLINE_TAB_DATABASE.length,
      tabs: results,
    });
  } catch (err) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Internal Server Error",
      },
      { status: 500 }
    );
  }
}
