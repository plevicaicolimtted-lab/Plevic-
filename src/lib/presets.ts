import type { VideoAspectRatio, VideoDuration, VideoResolution } from '../../shared/types.ts';

export interface PromptReferencePreset {
  id: string;
  title: string;
  category: string;
  imageUrl: string;
  aspectRatio: VideoAspectRatio;
  resolution: VideoResolution;
  duration: VideoDuration;
  prompt: string;
  negativePrompt: string;
}

export const HERO_STUDIO_BACKDROP = '/src/assets/images/cinema_studio_backdrop_1798814326710.jpg';

export const PROMPT_REFERENCE_PRESETS: PromptReferencePreset[] = [
  {
    id: 'nordic-coast',
    title: 'Nordic Cliff Dusk',
    category: 'Landscape',
    imageUrl: '/src/assets/images/preset_coastal_dusk_1798814325025.jpg',
    aspectRatio: '16:9',
    resolution: '720p',
    duration: 5,
    prompt:
      'Slow cinematic tracking shot along a rugged Nordic coastal cliff at dusk, overcast sky with warm horizon light, mist rising off calm steel-blue waves, natural 35mm documentary camera motion, realistic water texture.',
    negativePrompt: 'jitter, flicker, oversaturated, cartoon, text, watermark, distorted horizon',
  },
  {
    id: 'lens-macro',
    title: 'Anodized Prime Lens',
    category: 'Product Macro',
    imageUrl: '/src/assets/images/preset_product_macro_1798814324226.jpg',
    aspectRatio: '4:3',
    resolution: '720p',
    duration: 5,
    prompt:
      'Smooth motorized dolly push-in toward a brushed anodized aluminum cinema lens resting on matte dark slate, single soft tungsten key light slowly gliding across knurled focus rings, shallow depth of field, subtle bokeh.',
    negativePrompt: 'shaky camera, plastic texture, flickering reflections, text overlay, blur',
  },
  {
    id: 'brutalist-light',
    title: 'Gallery Stairwell Light',
    category: 'Vertical Reel',
    imageUrl: '/src/assets/images/preset_vertical_atelier_1798814325450.jpg',
    aspectRatio: '9:16',
    resolution: '720p',
    duration: 8,
    prompt:
      'Static architectural frame tilting slowly upward inside a minimalist concrete gallery stairwell, warm late-afternoon sunlight beam filled with gently drifting dust motes, crisp geometric shadows, natural film grain.',
    negativePrompt: 'warped architecture, fast pan, neon colors, artificial lens flare, text',
  },
  {
    id: 'courtyard-rain',
    title: 'Rain Courtyard Reflection',
    category: 'Atmosphere',
    imageUrl: '/src/assets/images/cinema_studio_backdrop_1798814326710.jpg',
    aspectRatio: '16:9',
    resolution: '720p',
    duration: 5,
    prompt:
      'Steady wide-angle shot through a modernist courtyard during light blue-hour rain, warm tungsten interior lights reflecting softly on wet dark basalt stone, two silhouetted pedestrians walking slowly under umbrellas, anamorphic depth.',
    negativePrompt: 'neon cyberpunk glow, warped figures, strobe flicker, watermark, text',
  },
];
