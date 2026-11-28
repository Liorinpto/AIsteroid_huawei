import { UIAbility } from '@kit.AbilityKit';
import { window } from '@kit.ArkUI';
import { Runtime } from '../bridge/Runtime';

export default class EntryAbility extends UIAbility {
  onCreate(): void { Runtime.context = this.context; }
  onWindowStageCreate(stage: window.WindowStage): void {
    stage.getMainWindow().then((main: window.Window) => {
      // Keep the Web below the status bar and above the navigation bar/keyboard.
      return main.setWindowLayoutFullScreen(false);
    }).catch(() => {});
    stage.loadContent('pages/Index');
  }
  onForeground(): void { Runtime.onState?.(true); }
  onBackground(): void { Runtime.onState?.(false); }
  onDestroy(): void { Runtime.onState = undefined; Runtime.context = undefined; }
}
