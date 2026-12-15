export function ReviewPage(props: { id: string }) {
  return (
    <section class="card">
      <h1>Game review</h1>
      <p>The review is the next part being built. Your game is saved and will be ready to review once it's added.</p>
      <a href={`#/game/${props.id}`}>Back to the game</a>
    </section>
  );
}
