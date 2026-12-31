<!-- A box of a fixed shape, so that nothing below moves when the picture arrives. -->
<script lang="ts">
  let { class: className, src, alt, aspect }: { class: string; src: string; alt: string; aspect?: string } = $props()
</script>

<div class="sui-media {className}" data-aspect={aspect}>
  <img referrerpolicy="no-referrer" {alt} src={src || undefined} />
</div>
