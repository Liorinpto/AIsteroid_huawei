import { common } from '@kit.AbilityKit';

export class Runtime {
  static context: common.UIAbilityContext | undefined = undefined;
  static onState: ((active: boolean) => void) | undefined = undefined;
}
