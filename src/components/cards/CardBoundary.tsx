import { Component, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { CardFrame } from "./CardFrame";

export function CardFailed({ children, onRetry }: { children: ReactNode; onRetry: () => void }) {
  return (
    <CardFrame>
      <p className="text-sm text-muted-foreground">{children}</p>
      <Button size="sm" variant="outline" className="mt-3" onClick={onRetry}>
        Try again
      </Button>
    </CardFrame>
  );
}

export class CardBoundary extends Component<{ onRetry: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError = () => ({ failed: true });

  retry = () => {
    this.props.onRetry();
    this.setState({ failed: false });
  };

  render() {
    return this.state.failed ? <CardFailed onRetry={this.retry}>This card could not be shown.</CardFailed> : this.props.children;
  }
}
