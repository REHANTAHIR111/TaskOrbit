import { publicAssetUrl } from '../runtimeConfig';

export default function TaskOrbitMark() {
    return <img className="orbit-mark" src={publicAssetUrl('icons/taskorbit.svg')} alt="" width="36" height="36" />;
}
