export default function WorkspaceLoading() {
  return (
    <main id="main-content" tabIndex={-1} className="inventory-shell">
      <h1>Workspace</h1>
      <section className="inventory-section">
        <p role="status" className="loading-records">
          Loading workspace…
        </p>
      </section>
    </main>
  );
}
