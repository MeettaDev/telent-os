import type { Dictionary } from "@/common/i18n/dictionaries";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export function AppActivityPanel({ dictionary }: { dictionary: Dictionary }) {
  const t = dictionary.today.activity;
  return (
    <Card aria-labelledby="activity-title">
      <CardHeader className="px-4 pt-4 pb-3 lg:px-6 lg:pt-6">
        <CardTitle id="activity-title" className="text-base leading-6">
          {t.title}
        </CardTitle>
      </CardHeader>
      <CardContent className="px-4 pb-4 lg:px-6 lg:pb-6">
        <p className="text-sm text-muted-foreground">{t.empty}</p>
      </CardContent>
    </Card>
  );
}
