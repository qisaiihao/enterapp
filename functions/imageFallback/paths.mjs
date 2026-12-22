// 诗人头像由 poets/<诗人名>/<上传者>_<时间>.jpg 生成，目录名可以包含中文、空格和间隔号。
const IMAGE_PATH = /^(?:user_avatars|user_backgrounds|user_signatures|post_images|comment_images|poet_avatars|sticker|activities\/covers|activity-notices|poets\/(?!\.{1,2}\/)[^/\\%?#\x00-\x1f]+)\/[\w-]+\.(?:jpe?g|png|webp|gif)$/i;

export function isPublicImageKey(key) {
    return typeof key === 'string' && IMAGE_PATH.test(key);
}
