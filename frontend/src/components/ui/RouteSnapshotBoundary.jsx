import { Component } from "react";
import { captureRouteSnapshot } from "../../services/routeSnapshot";

// React's pre-mutation lifecycle captures the outgoing visual while the old
// DOM is still intact. The destination mounts in the same commit.
export default class RouteSnapshotBoundary extends Component {
  getSnapshotBeforeUpdate(previous) {
    const { path, scope, contentRef, viewportRef } = this.props;
    if (previous.path === path || previous.scope !== scope) return null;
    const content = contentRef.current;
    if (!content?.querySelector('.content-stage--route[data-ready="true"]')) return null;
    const snapshot = captureRouteSnapshot(content, viewportRef.current);
    return snapshot ? { snapshot, path: previous.path, scope: previous.scope, title: previous.title } : null;
  }

  componentDidUpdate(_previous, _state, outgoing) {
    if (outgoing) this.props.onCapture(outgoing);
  }

  render() {
    return this.props.children;
  }
}
