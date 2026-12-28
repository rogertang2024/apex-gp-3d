import { VehicleInput } from '../physics/RapierVehicle';

export class InputManager {
  private keys = new Set<string>();
  private shiftUpQueued = false;
  private shiftDownQueued = false;
  private drsToggle = false;

  // Multi-touch phone / tablet virtual control states
  private touchThrottle = false;
  private touchBrake = false;
  private touchLeft = false;
  private touchRight = false;
  private touchBoost = false;

  private onCameraCycle?: () => void;
  private onCameraSelect?: (idx: 0 | 1 | 2 | 3) => void;
  private onResetCar?: () => void;
  private onToggleMinimap?: () => void;
  private onToggleRacingLine?: () => void;
  private onTogglePause?: () => void;

  constructor(callbacks: {
    onCameraCycle?: () => void;
    onCameraSelect?: (idx: 0 | 1 | 2 | 3) => void;
    onResetCar?: () => void;
    onToggleMinimap?: () => void;
    onToggleRacingLine?: () => void;
    onTogglePause?: () => void;
  }) {
    this.onCameraCycle = callbacks.onCameraCycle;
    this.onCameraSelect = callbacks.onCameraSelect;
    this.onResetCar = callbacks.onResetCar;
    this.onToggleMinimap = callbacks.onToggleMinimap;
    this.onToggleRacingLine = callbacks.onToggleRacingLine;
    this.onTogglePause = callbacks.onTogglePause;

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

    const code = e.code;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
      e.preventDefault();
    }

    if (!this.keys.has(code)) {
      if (code === 'KeyE') this.shiftUpQueued = true;
      if (code === 'KeyQ') this.shiftDownQueued = true;
      if (code === 'KeyF') this.drsToggle = !this.drsToggle;
      if (code === 'KeyC') this.onCameraCycle?.();
      if (code === 'Digit1') this.onCameraSelect?.(0);
      if (code === 'Digit2') this.onCameraSelect?.(1);
      if (code === 'Digit3') this.onCameraSelect?.(2);
      if (code === 'Digit4') this.onCameraSelect?.(3);
      if (code === 'KeyR') this.onResetCar?.();
      if (code === 'KeyM') this.onToggleMinimap?.();
      if (code === 'KeyL') this.onToggleRacingLine?.();
      if (code === 'KeyP' || code === 'Escape') this.onTogglePause?.();
    }

    this.keys.add(code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  public setTouchState(
    control: 'throttle' | 'brake' | 'left' | 'right' | 'boost',
    active: boolean
  ): void {
    switch (control) {
      case 'throttle':
        this.touchThrottle = active;
        break;
      case 'brake':
        this.touchBrake = active;
        break;
      case 'left':
        this.touchLeft = active;
        break;
      case 'right':
        this.touchRight = active;
        break;
      case 'boost':
        this.touchBoost = active;
        break;
    }
  }

  public resetTouch(): void {
    this.touchThrottle = false;
    this.touchBrake = false;
    this.touchLeft = false;
    this.touchRight = false;
    this.touchBoost = false;
  }

  public triggerShiftUp(): void {
    this.shiftUpQueued = true;
  }

  public triggerShiftDown(): void {
    this.shiftDownQueued = true;
  }

  public toggleDrs(): boolean {
    this.drsToggle = !this.drsToggle;
    return this.drsToggle;
  }

  public triggerCameraCycle(): void {
    this.onCameraCycle?.();
  }

  public triggerResetCar(): void {
    this.onResetCar?.();
  }

  public triggerTogglePause(): void {
    this.onTogglePause?.();
  }

  public triggerToggleMinimap(): void {
    this.onToggleMinimap?.();
  }

  public triggerToggleRacingLine(): void {
    this.onToggleRacingLine?.();
  }

  public poll(controllerSensitivity = 1.0): VehicleInput {
    let throttle = (this.keys.has('KeyW') || this.keys.has('ArrowUp') || this.touchThrottle) ? 1 : 0;
    let brake = (this.keys.has('KeyS') || this.keys.has('ArrowDown') || this.touchBrake) ? 1 : 0;
    let steer = ((this.keys.has('KeyA') || this.keys.has('ArrowLeft') || this.touchLeft) ? 1 : 0) -
                ((this.keys.has('KeyD') || this.keys.has('ArrowRight') || this.touchRight) ? 1 : 0);

    // Gamepad API support
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = pads[0];
    if (pad) {
      const axisX = Math.abs(pad.axes[0] || 0) > 0.08 ? -(pad.axes[0] || 0) * controllerSensitivity : 0;
      if (Math.abs(axisX) > Math.abs(steer)) steer = Math.max(-1, Math.min(1, axisX));
      const r2 = pad.buttons[7]?.value || 0;
      const l2 = pad.buttons[6]?.value || 0;
      if (r2 > throttle) throttle = r2;
      if (l2 > brake) brake = l2;
    }

    const shiftUp = this.shiftUpQueued;
    const shiftDown = this.shiftDownQueued;
    this.shiftUpQueued = false;
    this.shiftDownQueued = false;

    const ersBoost =
      this.keys.has('Space') ||
      this.keys.has('ShiftLeft') ||
      this.keys.has('ShiftRight') ||
      this.touchBoost ||
      Boolean(pad?.buttons[0]?.pressed);

    return {
      throttle,
      brake,
      steer,
      drsRequested: this.drsToggle,
      ersBoost,
      shiftUp,
      shiftDown,
    };
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
  }
}
