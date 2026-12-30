<template>
  <PoemSignature
    v-if="canShowSignature"
    :src="post.authorSignature"
    :settings="settings"
    :small="small"
    :series="series"
    :vertical="post.poemVertical"
  />
</template>

<script>
import PoemSignature from './PoemSignature.vue';
import { resolveSignatureLayout } from '@/utils/signatureLayout.js';

export default {
  name: 'PostSignature',
  components: { PoemSignature },
  props: {
    post: { type: Object, required: true },
    small: Boolean,
    series: Boolean
  },
  computed: {
    canShowSignature() {
      return !this.post.isAnonymous && this.post.isOriginal !== false && !!this.post.authorSignature;
    },
    settings() {
      return resolveSignatureLayout(this.post)?.[this.small ? 'excerpt' : 'full'];
    }
  }
};
</script>
