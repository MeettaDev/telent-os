import type { Dictionary } from "@/common/i18n/dictionaries";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export function ActionQueue({ dictionary }: { dictionary: Dictionary }) {
  const t = dictionary.today;
  return (
    <Card className="min-w-0" aria-labelledby="queue-title">
      <CardHeader className="px-4 pt-4 pb-3 lg:px-6 lg:pt-6">
        <CardTitle id="queue-title" className="text-base leading-6">
          {t.doFirst}
        </CardTitle>
      </CardHeader>
      <CardContent className="px-4 pb-4 lg:px-6 lg:pb-6">
        <p className="text-sm text-muted-foreground">{t.queueEmpty}</p>
      </CardContent>
    </Card>
  );
}
