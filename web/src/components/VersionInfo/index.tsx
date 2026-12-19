import { Tooltip } from 'antd';
import dayjs from 'dayjs';
import styles from './index.module.less';

const { builtAt, commit } = __APP_BUILD_INFO__;

export default function VersionInfo() {
  const version = builtAt ? dayjs(builtAt).format('YYYYMMDDHHmm') : '开发模式';

  return (
    <Tooltip title={commit ? `Commit: ${commit}` : '开发模式'}>
      <span className={styles.versionInfo}>版本:{version}</span>
    </Tooltip>
  );
}
