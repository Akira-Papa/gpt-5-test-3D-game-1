declare module 'three/examples/jsm/controls/PointerLockControls.js' {
  import { Camera } from 'three'
  import { EventDispatcher } from 'three'
  export class PointerLockControls extends EventDispatcher {
    constructor(camera: Camera, domElement?: HTMLElement)
    lock(): void
    unlock(): void
    isLocked: boolean
  }
}

