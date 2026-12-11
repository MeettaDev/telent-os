"use client";

import { AppSidebar } from "@/common/components/AppSidebar";
import { LoadingStatus, SkeletonBlock } from "@/common/components/RegionSkeleton";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
import { Card, CardContent } from "@/components/ui/card";
import { useLocale } from "@/providers/locale-provider";

/** Shown while Today loads on navigation, so the sidebar stays and the page never goes blank. Only this route: it sits in the `(today)` group, not above every workspace page. */
export default function TodayLoading() {
  const t = useLocale().dictionary.today;
  return (
    <div className="flex min-h-dvh bg-background">
      <AppSidebar />
      <main id="main-content" aria-busy="true" className="min-w-0 flex-1 md:px-6 xl:px-12">
        <WorkspacePageHeader title={t.title} />
        <LoadingStatus />
        <div className="space-y-4 px-4 pb-6 md:px-6 xl:px-8">
          <div className="grid grid-cols-3 gap-2 md:grid-cols-5">
            {Array.from({ length: 5 }, (_, index) => (
              <Card key={index}>
                <CardContent className="flex flex-col items-center gap-2 px-3 py-3.5">
                  <SkeletonBlock className="h-4 w-16" />
                  <SkeletonBlock className="h-7 w-8" />
                </CardContent>
              </Card>
            ))}
          </div>
          <Card>
            <CardContent className="space-y-3 p-4">
              {Array.from({ length: 6 }, (_, index) => (
                <div key={index} className="space-y-2">
                  <SkeletonBlock className="h-4 w-1/3" />
                  <SkeletonBlock className="h-4 w-2/3" />
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </main>
    </div>
  );
}
